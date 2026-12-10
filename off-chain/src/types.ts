import type { IFetcher, ISubmitter, UTxO } from "@meshsdk/core";

/** Plutus version targeted by RotaVault's compiled validators. */
export const LANGUAGE_VERSION = "V3" as const;

/** Default singleton token name (UTF-8) for ContractsLibrary's settings NFT. */
export const DEFAULT_SETTINGS_TOKEN_NAME = "ROTAVAULT_SETTINGS";

/** Grace period added past `endTime` on linear vesting outputs (24 hours in ms). */
export const VESTING_RECOVERY_GRACE_MS = 86_400_000n;

/** Default refundable deposit locked in a circle vault to cover min-UTxO ADA. */
export const DEFAULT_CREATOR_DEPOSIT = 8_000_000n;

export const BPS_DENOMINATOR = 10_000n;

export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export type RotaVaultValidators = {
  linearVesting: string;
  settings: string;
  circle: string;
  settlement: string;
};

export type OutRef = {
  txHash: string;
  outputIndex: number;
};

export type CredentialSpec = {
  type: "vkey" | "script";
  hash: string;
};

export type AssetClass = {
  policyId: string;
  assetNameHex: string;
};

export const ADA_ASSET: AssetClass = { policyId: "", assetNameHex: "" };

/** CIP-33 reference-script UTxO out-refs eliminating inline script overhead. */
export type ReferenceScripts = {
  circle?: OutRef;
  settlement?: OutRef;
  linearVesting?: OutRef;
};

/** Static parameters identifying a deployed RotaVault instance. */
export type DeploymentParams = {
  settingsSeed: OutRef;
  proposeAuth: CredentialSpec;
  applyAuth: CredentialSpec;
  applyDelayMs: bigint;
  settingsTokenNameHex: string;
  referenceScripts?: ReferenceScripts;
};

/** Parameterised CBOR scripts and derived on-chain identifiers. */
export type RotaVaultScripts = {
  linearVestingScript: string;
  linearVestingHash: string;
  linearVestingAddress: string;
  settingsScript: string;
  settingsPolicyId: string;
  settingsAddress: string;
  settingsTokenNameHex: string;
  settingsUnit: string;
  circleScript: string;
  circlePolicyId: string;
  circleAddress: string;
  settlementScript: string;
  settlementHash: string;
  settlementRewardAddress: string;
};

export type ProtocolSettings = {
  treasury: string;
  feeBps: bigint;
  minMembers: bigint;
  maxMembers: bigint;
  minQuota: bigint;
  minOutputAda: bigint;
  vestingScriptHash: string;
  settlementScriptHash: string;
};

export type SettingsDatum = {
  current: ProtocolSettings;
  next: ProtocolSettings | null;
  nextApplyMs: bigint | null;
};

export type SettingsOnChain = {
  utxo: UTxO;
  datum: SettingsDatum;
};

export type CircleConfig = {
  creator: string;
  creatorDeposit: bigint;
  targetMembers: bigint;
  potAsset: AssetClass;
  collateralAsset: AssetClass;
  quota: bigint;
  collateralBond: bigint;
  slashPerQuota: bigint;
  roundDurationMs: bigint;
  joinDeadlineMs: bigint;
  feeBps: bigint;
  vestingBps: bigint;
  vestingDurationMs: bigint;
};

export type MemberState = {
  address: string;
  collateralRemaining: bigint;
  paidCurrentRound: boolean;
  defaultsCount: bigint;
};

export type CircleStatus =
  | { kind: "Recruiting" }
  | { kind: "Active"; round: bigint; roundDeadlineMs: bigint }
  | { kind: "Completed" }
  | { kind: "WindingDown"; failedRound: bigint }
  | { kind: "Cancelled" };

export type CircleDatum = {
  circleId: string;
  config: CircleConfig;
  status: CircleStatus;
  members: MemberState[];
  roundPotCollected: bigint;
  roundSlashedCollateral: bigint;
};

export type CircleOnChain = {
  utxo: UTxO;
  datum: CircleDatum;
};

export type VestedAsset = {
  policyId: string;
  assetNameHex: string;
  total: bigint;
};

export type VestingDatum = {
  beneficiary: CredentialSpec;
  locker: CredentialSpec;
  vesting: VestedAsset[];
  startTimeMs: bigint;
  endTimeMs: bigint;
  recoveryTimeMs: bigint;
};

export type VestingOnChain = {
  utxo: UTxO;
  datum: VestingDatum;
};

export type PayoutKind =
  | "WinnerInstant"
  | "WinnerSlashedCollateral"
  | "ProtocolFee"
  | "LeaveRefund"
  | "ExitRefund"
  | "CreatorDepositReturn";

export type PayoutSplit = {
  fee: bigint;
  instant: bigint;
  vested: bigint;
};

export type ReadProvider = IFetcher;
export type RotaVaultProvider = IFetcher & ISubmitter;

export type CreateCircleInput = {
  targetMembers: number | bigint;
  quota: bigint;
  collateralBond: bigint;
  slashPerQuota?: bigint;
  potAsset?: AssetClass;
  collateralAsset?: AssetClass;
  roundDurationMs: number | bigint;
  joinDeadlineMs: number | bigint;
  vestingBps?: number | bigint;
  vestingDurationMs?: number | bigint;
  creatorDeposit?: bigint;
  /** Optional explicit POSIX ms upper bound (slot-aligned to 1000 ms). */
  upperBoundMs?: number;
};

export type SavedDeployment = {
  network: "preprod" | "preview" | "mainnet";
  deployedAt: string;
  params: {
    settingsSeed: OutRef;
    proposeAuth: CredentialSpec;
    applyAuth: CredentialSpec;
    applyDelayMs: string;
    settingsTokenNameHex: string;
    referenceScripts?: ReferenceScripts;
  };
  scripts: {
    linearVestingHash: string;
    linearVestingAddress: string;
    settingsPolicyId: string;
    settingsAddress: string;
    settingsUnit: string;
    circlePolicyId: string;
    circleAddress: string;
    settlementHash: string;
    settlementRewardAddress: string;
  };
  txs: {
    settingsBootstrapTx: string;
    settlementRegisterTx: string;
    refScriptTxs?: {
      circle: string;
      settlement: string;
      linearVesting: string;
    };
    demoTxs?: Record<string, string>;
  };
};
