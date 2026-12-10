import {
  Data,
  deserializeAddress,
  deserializeDatum,
  resolveDataHash,
  serializeAddressObj,
} from "@meshsdk/core";

import {
  AssetClass,
  BPS_DENOMINATOR,
  CircleConfig,
  CircleDatum,
  CircleStatus,
  CredentialSpec,
  MemberState,
  OutRef,
  PayoutKind,
  PayoutSplit,
  ProtocolSettings,
  SettingsDatum,
  VestedAsset,
  VestingDatum,
} from "./types.js";

// -----------------------------------------------------------------------------
// Low-level Mesh Data constructors (Plutus V3 / Aiken canonical encodings)
// -----------------------------------------------------------------------------

export function constr(alternative: number, fields: Data[] = []): Data {
  return { alternative, fields };
}

export function encodeBool(value: boolean): Data {
  return constr(value ? 1 : 0, []);
}

export function encodeOption<T>(
  value: T | null | undefined,
  encode: (v: T) => Data,
): Data {
  return value === null || value === undefined
    ? constr(1, [])
    : constr(0, [encode(value)]);
}

export function encodeCredential(cred: CredentialSpec): Data {
  return constr(cred.type === "vkey" ? 0 : 1, [cred.hash]);
}

export function encodeOutRef(ref: OutRef): Data {
  return constr(0, [ref.txHash, BigInt(ref.outputIndex)]);
}

export function encodeAddress(bech32: string): Data {
  const d = deserializeAddress(bech32);
  const payment = d.pubKeyHash
    ? constr(0, [d.pubKeyHash])
    : constr(1, [d.scriptHash]);
  const stake = d.stakeCredentialHash
    ? constr(0, [constr(0, [constr(0, [d.stakeCredentialHash])])])
    : d.stakeScriptCredentialHash
      ? constr(0, [constr(0, [constr(1, [d.stakeScriptCredentialHash])])])
      : constr(1, []);
  return constr(0, [payment, stake]);
}

export function encodeAssetClass(asset: AssetClass): Data {
  return constr(0, [asset.policyId, asset.assetNameHex]);
}

export function encodeProtocolSettings(ps: ProtocolSettings): Data {
  return constr(0, [
    encodeAddress(ps.treasury),
    ps.feeBps,
    ps.minMembers,
    ps.maxMembers,
    ps.minQuota,
    ps.minOutputAda,
    ps.vestingScriptHash,
    ps.settlementScriptHash,
  ]);
}

export function encodeSettingsDatum(sd: SettingsDatum): Data {
  return constr(0, [
    encodeProtocolSettings(sd.current),
    encodeOption(sd.next, encodeProtocolSettings),
    encodeOption(sd.nextApplyMs, (ms) => ms),
  ]);
}

export function encodeCircleConfig(cfg: CircleConfig): Data {
  return constr(0, [
    encodeAddress(cfg.creator),
    cfg.creatorDeposit,
    cfg.targetMembers,
    encodeAssetClass(cfg.potAsset),
    encodeAssetClass(cfg.collateralAsset),
    cfg.quota,
    cfg.collateralBond,
    cfg.slashPerQuota,
    cfg.roundDurationMs,
    cfg.joinDeadlineMs,
    cfg.feeBps,
    cfg.vestingBps,
    cfg.vestingDurationMs,
  ]);
}

export function encodeMemberState(m: MemberState): Data {
  return constr(0, [
    encodeAddress(m.address),
    m.collateralRemaining,
    encodeBool(m.paidCurrentRound),
    m.defaultsCount,
  ]);
}

export function encodeCircleStatus(status: CircleStatus): Data {
  switch (status.kind) {
    case "Recruiting":
      return constr(0, []);
    case "Active":
      return constr(1, [status.round, status.roundDeadlineMs]);
    case "Completed":
      return constr(2, []);
    case "WindingDown":
      return constr(3, [status.failedRound]);
    case "Cancelled":
      return constr(4, []);
  }
}

export function encodeCircleDatum(datum: CircleDatum): Data {
  return constr(0, [
    datum.circleId,
    encodeCircleConfig(datum.config),
    encodeCircleStatus(datum.status),
    datum.members.map(encodeMemberState),
    datum.roundPotCollected,
    datum.roundSlashedCollateral,
  ]);
}

const PAYOUT_KIND_INDEX: Record<PayoutKind, number> = {
  WinnerInstant: 0,
  WinnerSlashedCollateral: 1,
  ProtocolFee: 2,
  LeaveRefund: 3,
  ExitRefund: 4,
  CreatorDepositReturn: 5,
};

export function encodePayoutTag(
  circleId: string,
  index: number | bigint,
  kind: PayoutKind,
): Data {
  return constr(0, [circleId, BigInt(index), constr(PAYOUT_KIND_INDEX[kind], [])]);
}

export function encodeVestingDatum(datum: VestingDatum): Data {
  return constr(0, [
    encodeCredential(datum.beneficiary),
    encodeCredential(datum.locker),
    datum.vesting.map((a) => constr(0, [a.policyId, a.assetNameHex, a.total])),
    datum.startTimeMs,
    datum.endTimeMs,
    datum.recoveryTimeMs,
  ]);
}

// -----------------------------------------------------------------------------
// JSON-form Plutus data helpers (returned by Mesh `deserializeDatum`)
// -----------------------------------------------------------------------------

type JsonConstr = { constructor: number; fields: JsonData[] };
type JsonBytes = { bytes: string };
type JsonInt = { int: number | bigint | string };
type JsonList = { list: JsonData[] };
type JsonData = JsonConstr | JsonBytes | JsonInt | JsonList;

function asConstr(d: JsonData, label: string): JsonConstr {
  if (
    !d ||
    typeof d !== "object" ||
    !("constructor" in d) ||
    !("fields" in d) ||
    !Array.isArray(d.fields)
  ) {
    throw new Error(`Expected constructor for ${label}`);
  }
  return {
    constructor: Number((d as { constructor: number | bigint }).constructor),
    fields: d.fields,
  };
}

function asBytes(d: JsonData, label: string): string {
  if (!d || typeof d !== "object" || !("bytes" in d) || typeof d.bytes !== "string") {
    throw new Error(`Expected bytestring for ${label}`);
  }
  return d.bytes;
}

function asBigInt(d: JsonData, label: string): bigint {
  if (!d || typeof d !== "object" || !("int" in d)) {
    throw new Error(`Expected integer for ${label}`);
  }
  return BigInt(d.int);
}

function asList(d: JsonData, label: string): JsonData[] {
  if (!d || typeof d !== "object" || !("list" in d) || !Array.isArray(d.list)) {
    throw new Error(`Expected list for ${label}`);
  }
  return d.list;
}

function decodeBoolJson(d: JsonData, label: string): boolean {
  const c = asConstr(d, label);
  if (c.constructor === 0) return false;
  if (c.constructor === 1) return true;
  throw new Error(`Invalid Bool constructor ${c.constructor} for ${label}`);
}

function decodeOptionJson<T>(
  d: JsonData,
  label: string,
  decode: (inner: JsonData) => T,
): T | null {
  const c = asConstr(d, label);
  if (c.constructor === 1) return null;
  if (c.constructor === 0 && c.fields.length === 1) return decode(c.fields[0]);
  throw new Error(`Invalid Option constructor ${c.constructor} for ${label}`);
}

function decodeCredentialJson(d: JsonData, label: string): CredentialSpec {
  const c = asConstr(d, label);
  const hash = asBytes(c.fields[0], `${label}.hash`);
  if (c.constructor === 0) return { type: "vkey", hash };
  if (c.constructor === 1) return { type: "script", hash };
  throw new Error(`Invalid Credential constructor ${c.constructor} for ${label}`);
}

function decodeAddressJson(d: JsonData, networkId: 0 | 1): string {
  return serializeAddressObj(d as Parameters<typeof serializeAddressObj>[0], networkId);
}

function decodeAssetClassJson(d: JsonData, label: string): AssetClass {
  const c = asConstr(d, label);
  return {
    policyId: asBytes(c.fields[0], `${label}.policyId`),
    assetNameHex: asBytes(c.fields[1], `${label}.assetNameHex`),
  };
}

function decodeProtocolSettingsJson(d: JsonData, networkId: 0 | 1): ProtocolSettings {
  const c = asConstr(d, "ProtocolSettings");
  return {
    treasury: decodeAddressJson(c.fields[0], networkId),
    feeBps: asBigInt(c.fields[1], "feeBps"),
    minMembers: asBigInt(c.fields[2], "minMembers"),
    maxMembers: asBigInt(c.fields[3], "maxMembers"),
    minQuota: asBigInt(c.fields[4], "minQuota"),
    minOutputAda: asBigInt(c.fields[5], "minOutputAda"),
    vestingScriptHash: asBytes(c.fields[6], "vestingScriptHash"),
    settlementScriptHash: asBytes(c.fields[7], "settlementScriptHash"),
  };
}

export function decodeSettingsDatum(cborHex: string, networkId: 0 | 1): SettingsDatum {
  const root = asConstr(deserializeDatum<JsonData>(cborHex), "SettingsDatum");
  return {
    current: decodeProtocolSettingsJson(root.fields[0], networkId),
    next: decodeOptionJson(root.fields[1], "next", (inner) =>
      decodeProtocolSettingsJson(inner, networkId),
    ),
    nextApplyMs: decodeOptionJson(root.fields[2], "nextApplyMs", (inner) =>
      asBigInt(inner, "nextApplyMs"),
    ),
  };
}

function decodeCircleConfigJson(d: JsonData, networkId: 0 | 1): CircleConfig {
  const c = asConstr(d, "CircleConfig");
  return {
    creator: decodeAddressJson(c.fields[0], networkId),
    creatorDeposit: asBigInt(c.fields[1], "creatorDeposit"),
    targetMembers: asBigInt(c.fields[2], "targetMembers"),
    potAsset: decodeAssetClassJson(c.fields[3], "potAsset"),
    collateralAsset: decodeAssetClassJson(c.fields[4], "collateralAsset"),
    quota: asBigInt(c.fields[5], "quota"),
    collateralBond: asBigInt(c.fields[6], "collateralBond"),
    slashPerQuota: asBigInt(c.fields[7], "slashPerQuota"),
    roundDurationMs: asBigInt(c.fields[8], "roundDurationMs"),
    joinDeadlineMs: asBigInt(c.fields[9], "joinDeadlineMs"),
    feeBps: asBigInt(c.fields[10], "feeBps"),
    vestingBps: asBigInt(c.fields[11], "vestingBps"),
    vestingDurationMs: asBigInt(c.fields[12], "vestingDurationMs"),
  };
}

function decodeMemberStateJson(d: JsonData, networkId: 0 | 1): MemberState {
  const c = asConstr(d, "MemberState");
  return {
    address: decodeAddressJson(c.fields[0], networkId),
    collateralRemaining: asBigInt(c.fields[1], "collateralRemaining"),
    paidCurrentRound: decodeBoolJson(c.fields[2], "paidCurrentRound"),
    defaultsCount: asBigInt(c.fields[3], "defaultsCount"),
  };
}

function decodeCircleStatusJson(d: JsonData): CircleStatus {
  const c = asConstr(d, "CircleStatus");
  switch (c.constructor) {
    case 0:
      return { kind: "Recruiting" };
    case 1:
      return {
        kind: "Active",
        round: asBigInt(c.fields[0], "round"),
        roundDeadlineMs: asBigInt(c.fields[1], "roundDeadlineMs"),
      };
    case 2:
      return { kind: "Completed" };
    case 3:
      return {
        kind: "WindingDown",
        failedRound: asBigInt(c.fields[0], "failedRound"),
      };
    case 4:
      return { kind: "Cancelled" };
    default:
      throw new Error(`Invalid CircleStatus constructor ${c.constructor}`);
  }
}

export function decodeCircleDatum(cborHex: string, networkId: 0 | 1): CircleDatum {
  const root = asConstr(deserializeDatum<JsonData>(cborHex), "CircleDatum");
  return {
    circleId: asBytes(root.fields[0], "circleId"),
    config: decodeCircleConfigJson(root.fields[1], networkId),
    status: decodeCircleStatusJson(root.fields[2]),
    members: asList(root.fields[3], "members").map((m) =>
      decodeMemberStateJson(m, networkId),
    ),
    roundPotCollected: asBigInt(root.fields[4], "roundPotCollected"),
    roundSlashedCollateral: asBigInt(root.fields[5], "roundSlashedCollateral"),
  };
}

export function decodeVestingDatum(cborHex: string): VestingDatum {
  const root = asConstr(deserializeDatum<JsonData>(cborHex), "VestingDatum");
  const vesting: VestedAsset[] = asList(root.fields[2], "vesting").map((item) => {
    const c = asConstr(item, "VestedAsset");
    return {
      policyId: asBytes(c.fields[0], "policyId"),
      assetNameHex: asBytes(c.fields[1], "assetNameHex"),
      total: asBigInt(c.fields[2], "total"),
    };
  });
  return {
    beneficiary: decodeCredentialJson(root.fields[0], "beneficiary"),
    locker: decodeCredentialJson(root.fields[1], "locker"),
    vesting,
    startTimeMs: asBigInt(root.fields[3], "startTimeMs"),
    endTimeMs: asBigInt(root.fields[4], "endTimeMs"),
    recoveryTimeMs: asBigInt(root.fields[5], "recoveryTimeMs"),
  };
}

// -----------------------------------------------------------------------------
// Redeem data builders
// -----------------------------------------------------------------------------

export const settingsMintRedeemer = (outIx: number): Data =>
  constr(0, [BigInt(outIx)]);

export const settingsProposeRedeemer = (outIx: number): Data =>
  constr(0, [BigInt(outIx)]);

export const settingsApplyRedeemer = (outIx: number): Data =>
  constr(1, [BigInt(outIx)]);

export const createCircleMintRedeemer = (seed: OutRef, outIx: number): Data =>
  constr(0, [encodeOutRef(seed), BigInt(outIx)]);

export const burnCirclesMintRedeemer = (): Data => constr(1, []);

export const circleJoinRedeemer = (memberAddress: string, outIx: number): Data =>
  constr(0, [encodeAddress(memberAddress), BigInt(outIx)]);

export const circleLeaveRedeemer = (memberIndex: number, outIx: number): Data =>
  constr(1, [BigInt(memberIndex), BigInt(outIx)]);

export const circleCancelRedeemer = (outIx: number): Data =>
  constr(2, [BigInt(outIx)]);

export const circleContributeRedeemer = (memberIndex: number, outIx: number): Data =>
  constr(3, [BigInt(memberIndex), BigInt(outIx)]);

export const circleSlashRedeemer = (memberIndex: number, outIx: number): Data =>
  constr(4, [BigInt(memberIndex), BigInt(outIx)]);

export const circleLiquidateRedeemer = (memberIndex: number, outIx: number): Data =>
  constr(5, [BigInt(memberIndex), BigInt(outIx)]);

export const circleDisburseRedeemer = (outIx: number): Data =>
  constr(6, [BigInt(outIx)]);

export const circleClaimExitRedeemer = (memberIndex: number, outIx: number): Data =>
  constr(7, [BigInt(memberIndex), BigInt(outIx)]);

export const circleSettleAllRedeemer = (): Data => constr(8, []);

export const vestingClaimRedeemer = (): Data => constr(0, []);
export const vestingCancelRedeemer = (): Data => constr(1, []);
export const voidRedeemer = (): Data => constr(0, []);

// -----------------------------------------------------------------------------
// Pure arithmetic mirroring `on-chain/lib/rotavault/utils.ak`
// -----------------------------------------------------------------------------

export function isAda(asset: AssetClass): boolean {
  return asset.policyId === "" && asset.assetNameHex === "";
}

export function sameAsset(a: AssetClass, b: AssetClass): boolean {
  return a.policyId === b.policyId && a.assetNameHex === b.assetNameHex;
}

export function assetUnit(asset: AssetClass): string {
  return isAda(asset) ? "lovelace" : `${asset.policyId}${asset.assetNameHex}`;
}

/** Matches Aiken `blake2b_256(cbor.serialise(seed_utxo))`. */
export function deriveCircleId(seed: OutRef): string {
  return resolveDataHash(encodeOutRef(seed));
}

export function addUnit(
  bag: Record<string, bigint>,
  asset: AssetClass,
  qty: bigint,
): void {
  if (qty === 0n) return;
  const unit = assetUnit(asset);
  bag[unit] = (bag[unit] ?? 0n) + qty;
}

export function expectedVaultValue(
  circlePolicyId: string,
  datum: CircleDatum,
): Record<string, bigint> {
  const bag: Record<string, bigint> = {
    lovelace: datum.config.creatorDeposit,
    [`${circlePolicyId}${datum.circleId}`]: 1n,
  };
  addUnit(bag, datum.config.potAsset, datum.roundPotCollected);
  const totalCol = datum.members.reduce(
    (acc, m) => acc + m.collateralRemaining,
    datum.roundSlashedCollateral,
  );
  addUnit(bag, datum.config.collateralAsset, totalCol);
  return bag;
}

export function computePayoutSplit(
  potCollected: bigint,
  feeBps: bigint,
  vestingBps: bigint,
  potIsAda: boolean,
  minOutputAda: bigint,
): PayoutSplit {
  const rawFee = (potCollected * feeBps) / BPS_DENOMINATOR;
  const fee = potIsAda && rawFee < minOutputAda ? 0n : rawFee;
  const winnerNet = potCollected - fee;
  const rawVested = (winnerNet * vestingBps) / BPS_DENOMINATOR;
  const vested = potIsAda && rawVested < minOutputAda ? 0n : rawVested;
  const instant = winnerNet - vested;
  return { fee, instant, vested };
}

export function claimableExitAmounts(
  status: CircleStatus,
  quota: bigint,
  member: MemberState,
): { potRefund: bigint; collateralRefund: bigint } {
  const potRefund =
    status.kind === "WindingDown" && member.paidCurrentRound ? quota : 0n;
  return { potRefund, collateralRefund: member.collateralRemaining };
}

export function vestedQuantity(
  total: bigint,
  startMs: bigint,
  endMs: bigint,
  nowMs: bigint,
): bigint {
  if (nowMs <= startMs) return 0n;
  if (nowMs >= endMs) return total;
  return (total * (nowMs - startMs)) / (endMs - startMs);
}

/** Snap POSIX milliseconds to a whole second (slot boundary on preprod/devnet). */
export function alignToSlotMs(ms: number): number {
  return Math.floor(ms / 1000) * 1000;
}

/** Convert JSON-form Plutus parameter encodings matching `applyParamsToScript(..., "Mesh")`. */
export function paymentCredOf(bech32: string): CredentialSpec {
  const d = deserializeAddress(bech32);
  if (d.pubKeyHash) return { type: "vkey", hash: d.pubKeyHash };
  return { type: "script", hash: d.scriptHash };
}
