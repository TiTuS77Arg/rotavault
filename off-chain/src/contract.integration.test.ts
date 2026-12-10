import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, output, outputOf, stringToHex, TxBuilder, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { alignToSlotMs, paymentCredOf } from "./codec.js";
import { hasBundledBlueprint, RotaVaultContract } from "./contract.js";
import { resolveNetwork, waitForTx } from "./node.js";
import { DEFAULT_SETTINGS_TOKEN_NAME, DeploymentParams } from "./types.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet =
  (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("RotaVault E2E on Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET when devnet is live", () => {
      throw new Error("Devnet is live but no blueprint is bundled.");
    });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function newWallet(provider: YaciProvider): Promise<{
  wallet: MeshWallet;
  address: string;
}> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return { wallet, address: await wallet.getChangeAddress() };
}

async function topupWithRetry(
  provider: YaciProvider,
  address: string,
  ada: string,
  attempts = 5,
): Promise<void> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await provider.addressTopup(address, ada);
      return;
    } catch (err) {
      lastErr = err;
      await sleep(2_000);
    }
  }
  throw lastErr;
}

async function waitForUtxos(
  provider: YaciProvider,
  address: string,
  minCount: number,
): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const utxos = await provider.fetchAddressUTxOs(address);
    if (utxos.length >= minCount) return;
    await sleep(1_000);
  }
  throw new Error(`Timed out waiting for ${minCount} UTxO(s) at ${address}`);
}

async function chainNowMs(provider: YaciProvider): Promise<number> {
  const block = await provider.get("blocks/latest");
  return Number(block.time) * 1000;
}

async function waitUntilChainPast(
  provider: YaciProvider,
  targetMs: number,
  timeoutMs = 120_000,
): Promise<number> {
  const stop = Date.now() + timeoutMs;
  while (Date.now() < stop) {
    const now = await chainNowMs(provider);
    if (now > targetMs) return now;
    await sleep(1_500);
  }
  throw new Error(`Devnet clock did not pass ${targetMs} within ${timeoutMs} ms`);
}

async function signSubmitConfirm(
  provider: YaciProvider,
  built: { sign: () => Promise<unknown>; submit: () => Promise<unknown>; txHash: string },
): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, 60, 1_000);
  return built.txHash;
}

(canRun ? describe : describe.skip)("RotaVault E2E on Yaci devnet", () => {
  it(
    "runs full protocol lifecycle: settings, withdraw-0 registration, 3-member circle with vesting, default slash, batch exit, vesting claim, cancel, and insolvency wind-down",
    async () => {
      const provider = new YaciProvider(indexerUrl, adminUrl);
      const [admin, treasury, alice, bob, carol] = await Promise.all([
        newWallet(provider),
        newWallet(provider),
        newWallet(provider),
        newWallet(provider),
        newWallet(provider),
      ]);

      // Top up admin sequentially (Yaci's faucet spends a single UTxO serially),
      // then fan out collateral + spending UTxOs to all participants in one tx.
      await topupWithRetry(provider, admin.address, "25000");
      await waitForUtxos(provider, admin.address, 1);

      const network = await resolveNetwork(
        { kind: "yaci", url: indexerUrl, adminUrl },
        "preprod",
        provider,
      );

      const fundBuilder = new TxBuilder({ network, provider });
      const fanout = await fundBuilder.build(
        [
          output({ address: admin.address, value: { lovelace: 10_000_000n } }),
          output({ address: admin.address, value: { lovelace: 2_000_000_000n } }),
          output({ address: treasury.address, value: { lovelace: 10_000_000n } }),
          output({ address: alice.address, value: { lovelace: 10_000_000n } }),
          output({ address: alice.address, value: { lovelace: 5_000_000_000n } }),
          output({ address: bob.address, value: { lovelace: 10_000_000n } }),
          output({ address: bob.address, value: { lovelace: 5_000_000_000n } }),
          output({ address: carol.address, value: { lovelace: 10_000_000n } }),
          output({ address: carol.address, value: { lovelace: 5_000_000_000n } }),
        ],
        { payer: admin.wallet },
      );
      await signSubmitConfirm(provider, fanout);

      const adminUtxos = await admin.wallet.getUtxos();
      const seedUtxo =
        adminUtxos.find((u) => {
          const ada = u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0";
          return BigInt(ada) >= 50_000_000n;
        }) ?? adminUtxos[0];

      const adminCred = paymentCredOf(admin.address);
      const deployment: DeploymentParams = {
        settingsSeed: {
          txHash: seedUtxo.input.txHash,
          outputIndex: seedUtxo.input.outputIndex,
        },
        proposeAuth: adminCred,
        applyAuth: adminCred,
        applyDelayMs: 0n,
        settingsTokenNameHex: stringToHex(DEFAULT_SETTINGS_TOKEN_NAME),
      };

      const asClient = (wallet: MeshWallet) =>
        new RotaVaultContract({ provider, network, wallet, deployment });

      const adminClient = asClient(admin.wallet);
      const aliceClient = asClient(alice.wallet);
      const bobClient = asClient(bob.wallet);
      const carolClient = asClient(carol.wallet);

      // 1. Bootstrap singleton ContractsLibrary Settings NFT.
      await signSubmitConfirm(
        provider,
        await adminClient.bootstrapSettings(seedUtxo, {
          treasury: treasury.address,
          feeBps: 200n,
          minMembers: 2n,
          maxMembers: 12n,
          minQuota: 2_000_000n,
          minOutputAda: 2_000_000n,
        }),
      );
      const settings = await adminClient.fetchSettings();
      expect(settings?.datum.current.feeBps).toBe(200n);

      // 2. Register the withdraw-0 settlement stake credential (Conway cert).
      await signSubmitConfirm(provider, await adminClient.registerSettlementScript());

      // 2b. Publish CIP-33 reference scripts so every settlement stays ~1–2 KB.
      const refHolder =
        "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
      const refCircleTx = await adminClient.publishReferenceScript("circle", refHolder);
      await signSubmitConfirm(provider, refCircleTx);
      const refSettlementTx = await adminClient.publishReferenceScript(
        "settlement",
        refHolder,
      );
      await signSubmitConfirm(provider, refSettlementTx);
      const refVestingTx = await adminClient.publishReferenceScript(
        "linearVesting",
        refHolder,
      );
      await signSubmitConfirm(provider, refVestingTx);
      const rc = outputOf(refCircleTx, "ref_circle");
      const rs = outputOf(refSettlementTx, "ref_settlement");
      const rv = outputOf(refVestingTx, "ref_linearVesting");
      deployment.referenceScripts = {
        circle: { txHash: rc.txHash, outputIndex: rc.outputIndex },
        settlement: { txHash: rs.txHash, outputIndex: rs.outputIndex },
        linearVesting: { txHash: rv.txHash, outputIndex: rv.outputIndex },
      };

      // 3. Create a 3-member ADA/ADA circle: 50 ADA quota, 100 ADA bond, 2% fee, 30% vesting.
      const t0 = await chainNowMs(provider);
      const { built: createTx, circleId } = await aliceClient.createCircle({
        targetMembers: 3,
        quota: 50_000_000n,
        collateralBond: 100_000_000n,
        roundDurationMs: 10_000,
        joinDeadlineMs: t0 + 180_000,
        vestingBps: 3_000,
        vestingDurationMs: 8_000,
        upperBoundMs: alignToSlotMs(t0 + 20_000),
      });
      await signSubmitConfirm(provider, createTx);

      const loadCircle = async (id = circleId) => {
        const c = await adminClient.fetchCircleById(id);
        expect(c, `circle ${id} should exist on-chain`).not.toBeNull();
        return c!;
      };

      // 4. Alice, Bob, and Carol join (3rd join activates Round 0).
      let now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await aliceClient.joinCircle(await loadCircle(), alignToSlotMs(now + 20_000)),
      );
      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await bobClient.joinCircle(await loadCircle(), alignToSlotMs(now + 20_000)),
      );
      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await carolClient.joinCircle(await loadCircle(), alignToSlotMs(now + 20_000)),
      );

      let circle = await loadCircle();
      expect(circle.datum.status.kind).toBe("Active");

      // 5. Round 0 happy path: all 3 contribute 50 ADA, then disburse via withdraw-0.
      await signSubmitConfirm(provider, await aliceClient.contribute(await loadCircle(), 0));
      await signSubmitConfirm(provider, await bobClient.contribute(await loadCircle(), 1));
      await signSubmitConfirm(provider, await carolClient.contribute(await loadCircle(), 2));

      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await adminClient.disburseRound(await loadCircle(), alignToSlotMs(now + 10_000)),
      );

      // Verify Alice received her linear_vesting tranche (44.1 ADA = 30% of 147 ADA).
      const aliceVestings = await aliceClient.fetchVestings(alice.address);
      expect(aliceVestings.length).toBeGreaterThanOrEqual(1);
      const round0Vesting = aliceVestings[0];
      expect(round0Vesting.datum.vesting[0].total).toBe(44_100_000n);

      // 6. Round 1 default scenario: Bob and Carol pay, Alice defaults.
      await signSubmitConfirm(provider, await bobClient.contribute(await loadCircle(), 1));
      await signSubmitConfirm(provider, await carolClient.contribute(await loadCircle(), 2));
      circle = await loadCircle();
      expect(circle.datum.status.kind).toBe("Active");
      if (circle.datum.status.kind !== "Active") throw new Error("unreachable");
      const r1Deadline = Number(circle.datum.status.roundDeadlineMs);

      // Negative check: premature slash before deadline must be rejected.
      await expect(
        bobClient.slashDefault(circle, 0, r1Deadline),
      ).rejects.toThrow();

      // Wait until the devnet clock advances past round 1's deadline, then slash Alice.
      await waitUntilChainPast(provider, r1Deadline + 1_000);
      await signSubmitConfirm(
        provider,
        await bobClient.slashDefault(await loadCircle(), 0, r1Deadline + 1_000),
      );
      circle = await loadCircle();
      expect(circle.datum.members[0].collateralRemaining).toBe(50_000_000n);
      expect(circle.datum.members[0].defaultsCount).toBe(1n);

      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await adminClient.disburseRound(await loadCircle(), alignToSlotMs(now + 15_000)),
      );

      // 7. Round 2: all 3 contribute and disburse → circle reaches Completed.
      await signSubmitConfirm(provider, await aliceClient.contribute(await loadCircle(), 0));
      await signSubmitConfirm(provider, await bobClient.contribute(await loadCircle(), 1));
      await signSubmitConfirm(provider, await carolClient.contribute(await loadCircle(), 2));

      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await adminClient.disburseRound(await loadCircle(), alignToSlotMs(now + 15_000)),
      );
      circle = await loadCircle();
      expect(circle.datum.status.kind).toBe("Completed");

      // 8. Batch exit via withdraw-0 burns thread NFT and returns bonds + creator deposit.
      await signSubmitConfirm(provider, await adminClient.settleAllExits(circle));
      expect(await adminClient.fetchCircleById(circleId)).toBeNull();

      // 9. Alice claims her fully vested tranche from ContractsLibrary linear_vesting.
      await waitUntilChainPast(provider, Number(round0Vesting.datum.endTimeMs) + 1_000);
      await signSubmitConfirm(
        provider,
        await aliceClient.claimVesting(
          round0Vesting,
          Number(round0Vesting.datum.endTimeMs) + 1_000,
        ),
      );

      // 10. Recruiting Join -> Leave -> Cancel burns thread NFT cleanly.
      const tCancel = await chainNowMs(provider);
      const { built: c2Tx, circleId: c2Id } = await bobClient.createCircle({
        targetMembers: 2,
        quota: 50_000_000n,
        collateralBond: 50_000_000n,
        roundDurationMs: 6_000,
        joinDeadlineMs: tCancel + 120_000,
        upperBoundMs: alignToSlotMs(tCancel + 20_000),
      });
      await signSubmitConfirm(provider, c2Tx);
      await signSubmitConfirm(
        provider,
        await carolClient.joinCircle(await loadCircle(c2Id), alignToSlotMs(tCancel + 25_000)),
      );
      await signSubmitConfirm(
        provider,
        await carolClient.leaveCircle(await loadCircle(c2Id), 0),
      );
      await signSubmitConfirm(
        provider,
        await bobClient.cancelCircle(await loadCircle(c2Id)),
      );
      expect(await adminClient.fetchCircleById(c2Id)).toBeNull();

      // 11. Partial-bond Mode A: Alice exhausts her 1x bond in Round 0 then triggers WindingDown in Round 1.
      const t3 = await chainNowMs(provider);
      const { built: c3Tx, circleId: c3Id } = await bobClient.createCircle({
        targetMembers: 2,
        quota: 50_000_000n,
        collateralBond: 50_000_000n,
        roundDurationMs: 5_000,
        joinDeadlineMs: t3 + 120_000,
        upperBoundMs: alignToSlotMs(t3 + 15_000),
      });
      await signSubmitConfirm(provider, c3Tx);
      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await aliceClient.joinCircle(await loadCircle(c3Id), alignToSlotMs(now + 10_000)),
      );
      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await bobClient.joinCircle(await loadCircle(c3Id), alignToSlotMs(now + 8_000)),
      );
      await signSubmitConfirm(provider, await bobClient.contribute(await loadCircle(c3Id), 1));
      let c3 = await loadCircle(c3Id);
      if (c3.datum.status.kind !== "Active") throw new Error("expected active c3");
      const c3r0 = Number(c3.datum.status.roundDeadlineMs);
      await waitUntilChainPast(provider, c3r0 + 1_000);
      await signSubmitConfirm(
        provider,
        await bobClient.slashDefault(await loadCircle(c3Id), 0, c3r0 + 1_000),
      );
      now = await chainNowMs(provider);
      await signSubmitConfirm(
        provider,
        await adminClient.disburseRound(await loadCircle(c3Id), alignToSlotMs(now + 8_000)),
      );
      // Round 1: Bob pays 50 ADA, Alice has 0 collateral left and defaults -> LiquidateInsolvent.
      await signSubmitConfirm(provider, await bobClient.contribute(await loadCircle(c3Id), 1));
      c3 = await loadCircle(c3Id);
      if (c3.datum.status.kind !== "Active") throw new Error("expected active c3 r1");
      const c3r1 = Number(c3.datum.status.roundDeadlineMs);
      await waitUntilChainPast(provider, c3r1 + 1_000);
      await signSubmitConfirm(
        provider,
        await bobClient.liquidateInsolvent(await loadCircle(c3Id), 0, c3r1 + 1_000),
      );
      c3 = await loadCircle(c3Id);
      expect(c3.datum.status.kind).toBe("WindingDown");
      // Bob individually claims back BOTH his 50 ADA bond + 50 ADA round-1 quota (last claim burns NFT).
      await signSubmitConfirm(provider, await bobClient.claimExit(c3, 1));
      expect(await adminClient.fetchCircleById(c3Id)).toBeNull();
    },
    300_000,
  );
});
