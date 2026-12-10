//// Shared on-chain types and protocol bounds for RotaVault.

use aiken/crypto.{ScriptHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// Hard protocol ceilings enforced even on governance Settings proposals.
pub const max_fee_bps_cap: Int = 1_000

pub const max_members_cap: Int = 12

pub const min_members_floor: Int = 2

pub const max_vesting_bps_cap: Int = 8_000

pub const min_output_ada_floor: Int = 2_000_000

pub const bps_denominator: Int = 10_000

/// Grace period added after `end_time` when locking a winner's vested tranche
/// in ContractsLibrary's linear vesting contract (`start < end < recovery`).
pub const vesting_recovery_grace_ms: Int = 86_400_000

/// Token identifier; empty policy id and asset name denote ADA (lovelace).
pub type AssetClass {
  policy_id: PolicyId,
  asset_name: AssetName,
}

/// Payload stored inside ContractsLibrary's `SettingsDatum.current`.
pub type ProtocolSettings {
  treasury: Address,
  fee_bps: Int,
  min_members: Int,
  max_members: Int,
  min_quota: Int,
  min_output_ada: Int,
  vesting_script_hash: ScriptHash,
  settlement_script_hash: ScriptHash,
}

/// Immutable parameters fixed at circle creation.
pub type CircleConfig {
  creator: Address,
  creator_deposit: Int,
  target_members: Int,
  pot_asset: AssetClass,
  collateral_asset: AssetClass,
  quota: Int,
  collateral_bond: Int,
  slash_per_quota: Int,
  round_duration_ms: Int,
  join_deadline_ms: Int,
  fee_bps: Int,
  vesting_bps: Int,
  vesting_duration_ms: Int,
}

/// Per-member ledger state; list index defines the deterministic payout round.
pub type MemberState {
  address: Address,
  collateral_remaining: Int,
  paid_current_round: Bool,
  defaults_count: Int,
}

/// Lifecycle state of a RotaVault rotating savings circle.
pub type CircleStatus {
  Recruiting
  Active { round: Int, round_deadline_ms: Int }
  Completed
  WindingDown { failed_round: Int }
  Cancelled
}

/// Inline datum attached to the single authenticated UTxO of each circle.
pub type CircleDatum {
  circle_id: AssetName,
  config: CircleConfig,
  status: CircleStatus,
  members: List<MemberState>,
  round_pot_collected: Int,
  round_slashed_collateral: Int,
}

/// Distinguishes each payout purpose within a circle to block double satisfaction.
pub type PayoutKind {
  WinnerInstant
  WinnerSlashedCollateral
  ProtocolFee
  LeaveRefund
  ExitRefund
  CreatorDepositReturn
}

/// Inline datum required on every non-vesting payout output.
pub type PayoutTag {
  circle_id: AssetName,
  index: Int,
  kind: PayoutKind,
}

/// Redeemer for the shared `circle` thread-NFT minting policy.
pub type CircleMintRedeemer {
  CreateCircle { seed_utxo: OutputReference, out_ix: Int }
  BurnCircles
}

/// Redeemer for the `circle` spending validator.
pub type CircleRedeemer {
  Join { member: Address, out_ix: Int }
  Leave { member_index: Int, out_ix: Int }
  CancelCircle { out_ix: Int }
  Contribute { member_index: Int, out_ix: Int }
  SlashDefault { member_index: Int, out_ix: Int }
  LiquidateInsolvent { member_index: Int, out_ix: Int }
  DisburseRound { out_ix: Int }
  ClaimExit { member_index: Int, out_ix: Int }
  SettleAllExits
}
