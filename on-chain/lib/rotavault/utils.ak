//// Validation helpers shared by RotaVault's settings, circle, and settlement validators.

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{
  AssetName, Assets, PolicyId, ada_asset_name, ada_policy_id, from_lovelace,
  quantity_of,
}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, ValidityRange,
}
use contracts_library/settings/types as settings_types
use contracts_library/settings/utils as settings_utils
use rotavault/types.{
  Active, AssetClass, Cancelled, CircleConfig, CircleDatum, CircleStatus,
  Completed, MemberState, PayoutKind, PayoutTag, ProtocolSettings, Recruiting,
  WindingDown, bps_denominator, max_fee_bps_cap, max_members_cap,
  max_vesting_bps_cap, min_members_floor, min_output_ada_floor,
}

/// True when `asset` represents lovelace (ADA).
pub fn is_ada(asset: AssetClass) -> Bool {
  asset.policy_id == ada_policy_id && asset.asset_name == ada_asset_name
}

/// True when `asset` is either ADA or a well-formed 28-byte policy / <=32-byte name.
pub fn valid_asset_class(asset: AssetClass) -> Bool {
  is_ada(asset) || (
    bytearray.length(asset.policy_id) == 28 && bytearray.length(
      asset.asset_name,
    ) <= 32
  )
}

/// True when `addr` uses a 28-byte verification-key payment credential.
pub fn valid_vkey_address(addr: Address) -> Bool {
  when addr.payment_credential is {
    VerificationKey(vkh) -> bytearray.length(vkh) == 28
    Script(_) -> False
  }
}

/// Derive a globally unique circle thread-NFT asset name from the consumed seed UTxO.
pub fn derive_circle_id(seed_utxo: OutputReference) -> AssetName {
  blake2b_256(cbor.serialise(seed_utxo))
}

/// Strict validation predicate passed to ContractsLibrary's `settings` validator.
pub fn validate_protocol_settings(raw: Data) -> Bool {
  expect ps: ProtocolSettings = raw
  and {
    valid_vkey_address(ps.treasury),
    ps.fee_bps >= 0,
    ps.fee_bps <= max_fee_bps_cap,
    ps.min_members >= min_members_floor,
    ps.max_members >= ps.min_members,
    ps.max_members <= max_members_cap,
    ps.min_quota > 0,
    ps.min_output_ada >= min_output_ada_floor,
    bytearray.length(ps.vesting_script_hash) == 28,
    bytearray.length(ps.settlement_script_hash) == 28,
    ps.vesting_script_hash != ps.settlement_script_hash,
  }
}

/// Read and decode `ProtocolSettings` from the authenticated settings reference input.
pub fn read_protocol_settings(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> ProtocolSettings {
  let settings_types.SettingsDatum { current, .. } =
    settings_utils.get_settings_datum(tx, settings_policy, settings_token_name)
  expect ps: ProtocolSettings = current
  expect validate_protocol_settings(current)
  ps
}

/// Validate every immutable circle parameter against active `ProtocolSettings`.
pub fn validate_circle_config(
  config: CircleConfig,
  ps: ProtocolSettings,
  now_upper: Int,
) -> Bool {
  let same_asset = config.pot_asset == config.collateral_asset
  let pot_is_ada = is_ada(config.pot_asset)
  let col_is_ada = is_ada(config.collateral_asset)

  let full_pot = config.target_members * config.quota
  let (fee, instant, vested) =
    compute_payout_split(
      full_pot,
      config.fee_bps,
      config.vesting_bps,
      pot_is_ada,
      ps.min_output_ada,
    )
  let raw_full_fee = full_pot * config.fee_bps / bps_denominator

  let asset_bounds_ok = and {
      if same_asset {
        config.slash_per_quota == config.quota
      } else {
        config.slash_per_quota > 0
      },
      if pot_is_ada {
        and {
          config.quota >= ps.min_output_ada,
          raw_full_fee == 0 || raw_full_fee >= ps.min_output_ada,
          fee == raw_full_fee,
          instant >= ps.min_output_ada,
          vested == 0 || vested >= ps.min_output_ada,
        }
      } else {
        True
      },
      if col_is_ada {
        config.collateral_bond >= ps.min_output_ada && config.slash_per_quota >= ps.min_output_ada
      } else {
        True
      },
    }

  let vesting_ok =
    ( config.vesting_bps == 0 && config.vesting_duration_ms == 0 ) || (
      config.vesting_bps > 0 && config.vesting_bps <= max_vesting_bps_cap && config.vesting_duration_ms > 0
    )

  and {
    valid_vkey_address(config.creator),
    config.creator_deposit >= ps.min_output_ada,
    config.target_members >= ps.min_members,
    config.target_members <= ps.max_members,
    valid_asset_class(config.pot_asset),
    valid_asset_class(config.collateral_asset),
    config.quota >= ps.min_quota,
    config.collateral_bond > 0,
    config.slash_per_quota > 0,
    config.collateral_bond % config.slash_per_quota == 0,
    config.round_duration_ms > 0,
    now_upper < config.join_deadline_ms,
    config.fee_bps == ps.fee_bps,
    vesting_ok,
    asset_bounds_ok,
  }
}

/// Return `(protocol_fee, winner_instant, winner_vested)` using floor division.
/// Remainders flow deterministically to the winner's instant payout (zero dust).
pub fn compute_payout_split(
  pot_collected: Int,
  fee_bps: Int,
  vesting_bps: Int,
  pot_is_ada: Bool,
  min_output_ada: Int,
) -> (Int, Int, Int) {
  let raw_fee = pot_collected * fee_bps / bps_denominator
  let fee =
    if pot_is_ada && raw_fee < min_output_ada {
      0
    } else {
      raw_fee
    }
  let winner_net = pot_collected - fee
  let raw_vested = winner_net * vesting_bps / bps_denominator
  let vested =
    if pot_is_ada && raw_vested < min_output_ada {
      0
    } else {
      raw_vested
    }
  let instant = winner_net - vested
  (fee, instant, vested)
}

/// Extract the finite lower bound in POSIX ms, matching ContractsLibrary's
/// `validity_range.lower_bound` convention (`settings/spend`, `vesting/linear`).
pub fn finite_lower(range: ValidityRange) -> Int {
  expect Finite(lower) = range.lower_bound.bound_type
  lower
}

/// Extract the finite upper bound in POSIX ms, matching ContractsLibrary's
/// `validity_range.upper_bound` convention (`settings/spend`).
pub fn finite_upper(range: ValidityRange) -> Int {
  expect Finite(upper) = range.upper_bound.bound_type
  upper
}

/// Assert `value` holds strictly one token with quantity 1 under `policy_id`.
pub fn expect_single_policy_nft(value: Assets, policy_id: PolicyId) -> AssetName {
  expect [Pair(asset_name, qty)] =
    value
      |> assets.tokens(policy_id)
      |> dict.to_pairs()
  expect qty == 1
  asset_name
}

fn add_nonzero(v: Assets, asset: AssetClass, qty: Int) -> Assets {
  if qty == 0 {
    v
  } else {
    assets.add(v, asset.policy_id, asset.asset_name, qty)
  }
}

/// Sum of `collateral_remaining` across all enrolled members.
pub fn total_collateral(members: List<MemberState>) -> Int {
  when members is {
    [] -> 0
    [m, ..rest] -> m.collateral_remaining + total_collateral(rest)
  }
}

/// Exact canonical `Value` that a live circle vault UTxO must hold.
pub fn expected_vault_value(
  circle_policy: PolicyId,
  datum: CircleDatum,
) -> Assets {
  from_lovelace(datum.config.creator_deposit)
    |> assets.add(circle_policy, datum.circle_id, 1)
    |> add_nonzero(datum.config.pot_asset, datum.round_pot_collected)
    |> add_nonzero(
        datum.config.collateral_asset,
        datum.round_slashed_collateral + total_collateral(datum.members),
      )
}

/// True when `status` is one of the terminal exit states.
pub fn is_terminal(status: CircleStatus) -> Bool {
  when status is {
    Completed | WindingDown { .. } | Cancelled -> True
    Recruiting | Active { .. } -> False
  }
}

/// Claimable `(pot_refund, collateral_refund)` for `member` in a terminal state.
pub fn claimable_exit_amounts(
  status: CircleStatus,
  quota: Int,
  member: MemberState,
) -> (Int, Int) {
  let pot_refund =
    when status is {
      WindingDown { .. } ->
        if member.paid_current_round {
          quota
        } else {
          0
        }
      _ -> 0
    }
  (pot_refund, member.collateral_remaining)
}

/// True when every member has zero claimable balance remaining.
pub fn all_exits_settled(
  status: CircleStatus,
  quota: Int,
  members: List<MemberState>,
) -> Bool {
  list.all(
    members,
    fn(m) {
      let (p, c) = claimable_exit_amounts(status, quota, m)
      p == 0 && c == 0
    },
  )
}

/// True when a member with the same payment credential is already enrolled.
pub fn has_member_credential(members: List<MemberState>, addr: Address) -> Bool {
  list.any(
    members,
    fn(m) { m.address.payment_credential == addr.payment_credential },
  )
}

/// Append `item` to the end of `items`, preserving deterministic turn ordering.
pub fn append_member(
  items: List<MemberState>,
  item: MemberState,
) -> List<MemberState> {
  when items is {
    [] -> [item]
    [head, ..tail] -> [head, ..append_member(tail, item)]
  }
}

/// Remove the element at `target_ix`, returning `(removed, remaining)`.
pub fn remove_member_at(
  items: List<MemberState>,
  target_ix: Int,
) -> (MemberState, List<MemberState>) {
  expect target_ix >= 0
  when items is {
    [] -> fail
    [head, ..tail] ->
      if target_ix == 0 {
        (head, tail)
      } else {
        let (removed, rest) = remove_member_at(tail, target_ix - 1)
        (removed, [head, ..rest])
      }
  }
}

/// Replace the element at `target_ix` via `f`, returning `(old, updated_list)`.
pub fn update_member_at(
  items: List<MemberState>,
  target_ix: Int,
  f: fn(MemberState) -> MemberState,
) -> (MemberState, List<MemberState>) {
  expect target_ix >= 0
  when items is {
    [] -> fail
    [head, ..tail] ->
      if target_ix == 0 {
        (head, [f(head), ..tail])
      } else {
        let (old, rest) = update_member_at(tail, target_ix - 1, f)
        (old, [head, ..rest])
      }
  }
}

/// Reset `paid_current_round` to `False` for every member after disbursement.
pub fn reset_round_payments(members: List<MemberState>) -> List<MemberState> {
  list.map(members, fn(m) { MemberState { ..m, paid_current_round: False } })
}

/// Assert `outputs[out_ix]` matches the expected continuing circle UTxO exactly.
pub fn expect_circle_continuation(
  outputs: List<Output>,
  out_ix: Int,
  expected_address: Address,
  circle_policy: PolicyId,
  expected_datum: CircleDatum,
) -> Bool {
  expect Some(cont) = list.at(outputs, out_ix)
  let expected_data: Data = expected_datum
  and {
    cont.address == expected_address,
    cont.reference_script == None,
    cont.datum == InlineDatum(expected_data),
    cont.value == expected_vault_value(circle_policy, expected_datum),
  }
}

/// Verify that `mint` burns exactly `-1` of `(circle_policy, circle_id)`.
pub fn is_thread_burned(
  tx: Transaction,
  circle_policy: PolicyId,
  circle_id: AssetName,
) -> Bool {
  quantity_of(tx.mint, circle_policy, circle_id) == -1
}

/// Build an opaque inline-datum `Data` tag for payout disambiguation.
pub fn payout_tag_data(
  circle_id: AssetName,
  index: Int,
  kind: PayoutKind,
) -> Data {
  let tag: Data = PayoutTag { circle_id, index, kind }
  tag
}

/// True when `output` pays at least the requested pot & collateral amounts.
fn satisfies_amounts(
  value: Assets,
  pot_asset: AssetClass,
  pot_qty: Int,
  col_asset: AssetClass,
  col_qty: Int,
) -> Bool {
  if pot_asset == col_asset {
    quantity_of(value, pot_asset.policy_id, pot_asset.asset_name) >= pot_qty + col_qty
  } else {
    and {
      pot_qty == 0 || quantity_of(
        value,
        pot_asset.policy_id,
        pot_asset.asset_name,
      ) >= pot_qty,
      col_qty == 0 || quantity_of(
        value,
        col_asset.policy_id,
        col_asset.asset_name,
      ) >= col_qty,
    }
  }
}

/// True when `value` contains only ADA and (optionally) `allowed_asset`.
pub fn value_only_ada_and(value: Assets, allowed_asset: AssetClass) -> Bool {
  list.all(
    assets.flatten(value),
    fn(entry) {
      let (policy, name, _) = entry
      policy == ada_policy_id || (
        policy == allowed_asset.policy_id && name == allowed_asset.asset_name
      )
    },
  )
}

/// Find an output index not yet in `used` satisfying `predicate`, returning updated `used`.
pub fn claim_distinct_output(
  outputs: List<Output>,
  used: List<Int>,
  predicate: fn(Output) -> Bool,
) -> List<Int> {
  do_claim_distinct_output(outputs, 0, used, predicate)
}

fn do_claim_distinct_output(
  outputs: List<Output>,
  ix: Int,
  used: List<Int>,
  predicate: fn(Output) -> Bool,
) -> List<Int> {
  when outputs is {
    [] -> fail
    [out, ..rest] ->
      if !list.has(used, ix) && predicate(out) {
        [ix, ..used]
      } else {
        do_claim_distinct_output(rest, ix + 1, used, predicate)
      }
  }
}

/// Claim a distinct tagged payout output paying `(pot_qty, col_qty)` to full `target_addr`.
pub fn claim_tagged_payout(
  outputs: List<Output>,
  used: List<Int>,
  target_addr: Address,
  pot_asset: AssetClass,
  pot_qty: Int,
  col_asset: AssetClass,
  col_qty: Int,
  tag: Data,
) -> List<Int> {
  claim_distinct_output(
    outputs,
    used,
    fn(out) {
      and {
        out.address == target_addr,
        out.reference_script == None,
        out.datum == InlineDatum(tag),
        satisfies_amounts(out.value, pot_asset, pot_qty, col_asset, col_qty),
      }
    },
  )
}

/// Claim a distinct tagged ADA-only payout output to full `target_addr`.
pub fn claim_tagged_ada(
  outputs: List<Output>,
  used: List<Int>,
  target_addr: Address,
  lovelace: Int,
  tag: Data,
) -> List<Int> {
  let ada = AssetClass { policy_id: ada_policy_id, asset_name: ada_asset_name }
  claim_tagged_payout(outputs, used, target_addr, ada, lovelace, ada, 0, tag)
}
