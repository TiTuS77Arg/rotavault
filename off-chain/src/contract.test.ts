import {
  MeshWallet,
  outputReference,
  resolveDataHash,
  serializeData,
  stringToHex,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  claimableExitAmounts,
  computePayoutSplit,
  decodeCircleDatum,
  decodeSettingsDatum,
  decodeVestingDatum,
  deriveCircleId,
  encodeCircleDatum,
  encodeSettingsDatum,
  encodeVestingDatum,
  expectedVaultValue,
  paymentCredOf,
  vestedQuantity,
} from "./codec.js";
import {
  deriveScripts,
  findValidator,
  getRotaVaultValidators,
  hasBundledBlueprint,
  selectSeedUtxo,
} from "./contract.js";
import {
  ADA_ASSET,
  CircleDatum,
  CircleStatus,
  DEFAULT_SETTINGS_TOKEN_NAME,
  ProtocolSettings,
  SettingsDatum,
  VestingDatum,
} from "./types.js";

async function sampleAddress(seedByte: string, withStake: boolean): Promise<string> {
  const hash = seedByte.repeat(56);
  const { serializeAddressObj, pubKeyAddress } = await import("@meshsdk/core");
  return serializeAddressObj(
    withStake ? pubKeyAddress(hash, "9".repeat(56)) : pubKeyAddress(hash),
    0,
  );
}

describe("RotaVault Plutus V3 codec & math", () => {
  it("matches Mesh JSON outputReference blake2b-256 hash in deriveCircleId", () => {
    const txHash = "ab".repeat(32);
    const id = deriveCircleId({ txHash, outputIndex: 2 });
    const jsonHash = resolveDataHash(outputReference(txHash, 2), "JSON");
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(id).toBe(jsonHash);
  });

  it("round-trips SettingsDatum with and without pending proposal", async () => {
    const treasury = await sampleAddress("b", true);
    const current: ProtocolSettings = {
      treasury,
      feeBps: 200n,
      minMembers: 2n,
      maxMembers: 12n,
      minQuota: 2_000_000n,
      minOutputAda: 2_000_000n,
      vestingScriptHash: "3".repeat(56),
      settlementScriptHash: "4".repeat(56),
    };
    const next: ProtocolSettings = { ...current, feeBps: 150n };
    const datum: SettingsDatum = {
      current,
      next,
      nextApplyMs: 1_800_000_000_000n,
    };
    const cbor = serializeData(encodeSettingsDatum(datum));
    expect(decodeSettingsDatum(cbor, 0)).toEqual(datum);

    const idle: SettingsDatum = { current, next: null, nextApplyMs: null };
    expect(decodeSettingsDatum(serializeData(encodeSettingsDatum(idle)), 0)).toEqual(idle);
  });

  it("round-trips CircleDatum across all five statuses and base/enterprise addresses", async () => {
    const creator = await sampleAddress("c", false);
    const alice = await sampleAddress("1", true);
    const bob = await sampleAddress("2", false);
    const statuses: CircleStatus[] = [
      { kind: "Recruiting" },
      { kind: "Active", round: 1n, roundDeadlineMs: 1_796_950_000_000n },
      { kind: "Completed" },
      { kind: "WindingDown", failedRound: 2n },
      { kind: "Cancelled" },
    ];
    for (const status of statuses) {
      const datum: CircleDatum = {
        circleId: "ef".repeat(32),
        config: {
          creator,
          creatorDeposit: 8_000_000n,
          targetMembers: 2n,
          potAsset: ADA_ASSET,
          collateralAsset: ADA_ASSET,
          quota: 50_000_000n,
          collateralBond: 100_000_000n,
          slashPerQuota: 50_000_000n,
          roundDurationMs: 600_000n,
          joinDeadlineMs: 1_796_940_000_000n,
          feeBps: 200n,
          vestingBps: 3000n,
          vestingDurationMs: 3_600_000n,
        },
        status,
        members: [
          {
            address: alice,
            collateralRemaining: 50_000_000n,
            paidCurrentRound: true,
            defaultsCount: 1n,
          },
          {
            address: bob,
            collateralRemaining: 100_000_000n,
            paidCurrentRound: false,
            defaultsCount: 0n,
          },
        ],
        roundPotCollected: 100_000_000n,
        roundSlashedCollateral: 0n,
      };
      const cbor = serializeData(encodeCircleDatum(datum));
      expect(decodeCircleDatum(cbor, 0)).toEqual(datum);
    }
  });

  it("round-trips ContractsLibrary VestingDatum", () => {
    const datum: VestingDatum = {
      beneficiary: { type: "vkey", hash: "1".repeat(56) },
      locker: { type: "vkey", hash: "1".repeat(56) },
      vesting: [{ policyId: "", assetNameHex: "", total: 44_100_000n }],
      startTimeMs: 1_000_000n,
      endTimeMs: 4_600_000n,
      recoveryTimeMs: 91_000_000n,
    };
    const cbor = serializeData(encodeVestingDatum(datum));
    expect(decodeVestingDatum(cbor)).toEqual(datum);
  });

  it("conserves pot value exactly in computePayoutSplit with no dust", () => {
    const cases: [bigint, bigint, bigint, boolean][] = [
      [150_000_000n, 200n, 3000n, true],
      [100_000_003n, 150n, 3333n, true],
      [20_000_000n, 200n, 0n, true],
      [100_000_007n, 200n, 2500n, false],
    ];
    for (const [pot, feeBps, vestBps, isAdaPot] of cases) {
      const split = computePayoutSplit(pot, feeBps, vestBps, isAdaPot, 2_000_000n);
      expect(split.fee + split.instant + split.vested).toBe(pot);
    }
    const exact = computePayoutSplit(150_000_000n, 200n, 3000n, true, 2_000_000n);
    expect(exact).toEqual({
      fee: 3_000_000n,
      instant: 102_900_000n,
      vested: 44_100_000n,
    });
  });

  it("computes expectedVaultValue for same-asset and cross-asset circles", async () => {
    const policy = "2".repeat(56);
    const cid = "a".repeat(64);
    const alice = await sampleAddress("1", false);
    const tusdm = { policyId: "5".repeat(56), assetNameHex: stringToHex("tUSDM") };
    const datum: CircleDatum = {
      circleId: cid,
      config: {
        creator: alice,
        creatorDeposit: 8_000_000n,
        targetMembers: 2n,
        potAsset: tusdm,
        collateralAsset: ADA_ASSET,
        quota: 100_000_000n,
        collateralBond: 80_000_000n,
        slashPerQuota: 80_000_000n,
        roundDurationMs: 60_000n,
        joinDeadlineMs: 120_000n,
        feeBps: 200n,
        vestingBps: 0n,
        vestingDurationMs: 0n,
      },
      status: { kind: "Active", round: 0n, roundDeadlineMs: 180_000n },
      members: [
        {
          address: alice,
          collateralRemaining: 80_000_000n,
          paidCurrentRound: true,
          defaultsCount: 0n,
        },
      ],
      roundPotCollected: 100_000_000n,
      roundSlashedCollateral: 80_000_000n,
    };
    expect(expectedVaultValue(policy, datum)).toEqual({
      lovelace: 168_000_000n,
      [`${policy}${cid}`]: 1n,
      [`${tusdm.policyId}${tusdm.assetNameHex}`]: 100_000_000n,
    });

    const exitWinding = claimableExitAmounts(
      { kind: "WindingDown", failedRound: 0n },
      100_000_000n,
      datum.members[0],
    );
    expect(exitWinding).toEqual({ potRefund: 100_000_000n, collateralRefund: 80_000_000n });
    expect(vestedQuantity(100n, 10n, 20n, 15n)).toBe(50n);
    expect(vestedQuantity(100n, 10n, 20n, 25n)).toBe(100n);
  });

  it("handles missing validator gracefully", () => {
    expect(() => findValidator({ validators: [] }, "circle.mint")).toThrow(
      /not found in blueprint/,
    );
  });

  it("derives deterministic distinct scripts when blueprint is bundled", async () => {
    if (!hasBundledBlueprint()) return;
    const { bundledBlueprint } = await import("./contract.js");
    const v = getRotaVaultValidators(bundledBlueprint!);
    expect(v.linearVesting.length).toBeGreaterThan(0);

    const w = new MeshWallet({
      networkId: 0,
      key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
    });
    await w.init();
    const cred = paymentCredOf(await w.getChangeAddress());
    const scripts = deriveScripts(
      {
        settingsSeed: { txHash: "11".repeat(32), outputIndex: 0 },
        proposeAuth: cred,
        applyAuth: cred,
        applyDelayMs: 60_000n,
        settingsTokenNameHex: stringToHex(DEFAULT_SETTINGS_TOKEN_NAME),
      },
      0,
    );
    expect(new Set([
      scripts.linearVestingHash,
      scripts.settingsPolicyId,
      scripts.circlePolicyId,
      scripts.settlementHash,
    ]).size).toBe(4);
    expect(scripts.circleAddress).toMatch(/^addr_test1/);
    expect(scripts.settlementRewardAddress).toMatch(/^stake_test1/);

    const otherScripts = deriveScripts(
      {
        settingsSeed: { txHash: "22".repeat(32), outputIndex: 0 },
        proposeAuth: cred,
        applyAuth: cred,
        applyDelayMs: 60_000n,
        settingsTokenNameHex: stringToHex(DEFAULT_SETTINGS_TOKEN_NAME),
      },
      0,
    );
    expect(otherScripts.linearVestingHash).not.toBe(scripts.linearVestingHash);
    expect(otherScripts.linearVestingAddress).not.toBe(scripts.linearVestingAddress);
  });

  it("selects a clean non-collateral pure-ADA UTxO in selectSeedUtxo", () => {
    const picked = selectSeedUtxo([
      { id: "collateral", value: { lovelace: 5_000_000n } },
      { id: "nft-heavy", value: { lovelace: 40_000_000n, tokenA: 1n, tokenB: 1n } },
      { id: "clean-ada", value: { lovelace: 25_000_000n } },
    ]);
    expect(picked?.id).toBe("clean-ada");

    const fallbackMulti = selectSeedUtxo([
      { id: "many", value: { lovelace: 10_000_000n, a: 1n, b: 1n } },
      { id: "one", value: { lovelace: 10_000_000n, a: 1n } },
    ]);
    expect(fallbackMulti?.id).toBe("one");
  });
});
