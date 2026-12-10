//// Withdraw-0 settlement stake validator for RotaVault.
////
//// Validates every `DisburseRound` and `SettleAllExits` circle spend present in
//// the transaction in a single pass while threading `used_outputs` so no output
//// can ever satisfy two payout checks (within or across circles).
//// Registration policy reuses `contracts_library/withdraw_zero.accept_registration`.

use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Address, Credential, Script}
use cardano/assets.{AssetName, PolicyId, quantity_of}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, Input, Output, Spend, Transaction}
use contracts_library/vesting/types as vesting_types
use contracts_library/withdraw_zero.{accept_registration}
use rotavault/types.{
  Active, AssetClass, CircleDatum, CircleRedeemer, CircleStatus, Completed,
  CreatorDepositReturn, DisburseRound, ExitRefund, MemberState, ProtocolFee,
  ProtocolSettings, SettleAllExits, WinnerInstant, WinnerSlashedCollateral,
  vesting_recovery_grace_ms,
}
use rotavault/utils.{
  claim_distinct_output, claim_tagged_ada, claim_tagged_payout,
  claimable_exit_amounts, compute_payout_split, expect_circle_continuation,
  expect_single_policy_nft, finite_upper, is_ada, is_terminal, is_thread_burned,
  payout_tag_data, read_protocol_settings, reset_round_payments,
  value_only_ada_and,
}

validator settlement(
  circle_policy: PolicyId,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    accept_registration(certificate)
  }

  withdraw(_redeemer: Data, _account: Credential, tx: Transaction) {
    let ps = read_protocol_settings(tx, settings_policy, settings_token_name)
    let (used, handled_count) =
      validate_inputs(tx.inputs, circle_policy, ps, tx, [], 0)
    handled_count >= 1 && list.length(used) >= handled_count
  }

  else(_) {
    fail
  }
}

fn validate_inputs(
  inputs: List<Input>,
  circle_policy: PolicyId,
  ps: ProtocolSettings,
  tx: Transaction,
  used: List<Int>,
  handled: Int,
) -> (List<Int>, Int) {
  when inputs is {
    [] -> (used, handled)
    [input, ..rest] ->
      if input.output.address.payment_credential == Script(circle_policy) {
        expect Some(raw_rdmr) =
          pairs.get_first(tx.redeemers, Spend(input.output_reference))
        expect rdmr: CircleRedeemer = raw_rdmr
        when rdmr is {
          DisburseRound { out_ix } -> {
            let next_used =
              validate_disburse(input, out_ix, circle_policy, ps, tx, used)
            validate_inputs(
              rest,
              circle_policy,
              ps,
              tx,
              next_used,
              handled + 1,
            )
          }
          SettleAllExits -> {
            let next_used =
              validate_settle_all(input, circle_policy, tx, used)
            validate_inputs(
              rest,
              circle_policy,
              ps,
              tx,
              next_used,
              handled + 1,
            )
          }
          _ -> validate_inputs(rest, circle_policy, ps, tx, used, handled)
        }
      } else {
        validate_inputs(rest, circle_policy, ps, tx, used, handled)
      }
  }
}

fn expect_circle_datum(input: Input, circle_policy: PolicyId) -> CircleDatum {
  let thread_id = expect_single_policy_nft(input.output.value, circle_policy)
  expect InlineDatum(raw_datum) = input.output.datum
  expect datum: CircleDatum = raw_datum
  expect datum.circle_id == thread_id
  datum
}

fn validate_disburse(
  input: Input,
  out_ix: Int,
  circle_policy: PolicyId,
  ps: ProtocolSettings,
  tx: Transaction,
  used: List<Int>,
) -> List<Int> {
  expect !list.has(used, out_ix)
  let datum = expect_circle_datum(input, circle_policy)
  let CircleDatum {
    circle_id,
    config,
    status,
    members,
    round_pot_collected,
    round_slashed_collateral,
  } = datum

  expect Active { round, .. } = status
  expect list.all(members, fn(m) { m.paid_current_round })
  expect Some(winner) = list.at(members, round)

  let now_upper = finite_upper(tx.validity_range)
  let pot_is_ada = is_ada(config.pot_asset)
  let (fee, instant, vested) =
    compute_payout_split(
      round_pot_collected,
      config.fee_bps,
      config.vesting_bps,
      pot_is_ada,
      ps.min_output_ada,
    )

  let used_with_cont = [out_ix, ..used]

  let used_after_fee =
    if fee > 0 {
      claim_tagged_payout(
        tx.outputs,
        used_with_cont,
        ps.treasury,
        config.pot_asset,
        fee,
        config.collateral_asset,
        0,
        payout_tag_data(circle_id, round, ProtocolFee),
      )
    } else {
      used_with_cont
    }

  let used_after_instant =
    if instant > 0 {
      claim_tagged_payout(
        tx.outputs,
        used_after_fee,
        winner.address,
        config.pot_asset,
        instant,
        config.collateral_asset,
        0,
        payout_tag_data(circle_id, round, WinnerInstant),
      )
    } else {
      used_after_fee
    }

  let used_after_vesting =
    if vested > 0 {
      let end_time = now_upper + config.vesting_duration_ms
      let recovery_time = end_time + vesting_recovery_grace_ms
      // Both beneficiary and locker equal the winner's payment credential so
      // no third party can ever cancel or reclaim an unclaimed vested prize.
      let expected_vesting =
        vesting_types.VestingDatum {
          beneficiary: winner.address.payment_credential,
          locker: winner.address.payment_credential,
          vesting: [
            vesting_types.VestedAsset {
              policy: config.pot_asset.policy_id,
              name: config.pot_asset.asset_name,
              total: vested,
            },
          ],
          start_time: now_upper,
          end_time,
          recovery_time,
        }
      let expected_vesting_data: Data = expected_vesting
      let vesting_address =
        Address {
          payment_credential: Script(ps.vesting_script_hash),
          stake_credential: winner.address.stake_credential,
        }
      claim_distinct_output(
        tx.outputs,
        used_after_instant,
        fn(out) {
          and {
            out.address == vesting_address,
            out.reference_script == None,
            out.datum == InlineDatum(expected_vesting_data),
            value_only_ada_and(out.value, config.pot_asset),
            quantity_of(
              out.value,
              config.pot_asset.policy_id,
              config.pot_asset.asset_name,
            ) >= vested,
          }
        },
      )
    } else {
      used_after_instant
    }

  let used_after_slashed =
    if round_slashed_collateral > 0 {
      claim_tagged_payout(
        tx.outputs,
        used_after_vesting,
        winner.address,
        config.pot_asset,
        0,
        config.collateral_asset,
        round_slashed_collateral,
        payout_tag_data(circle_id, round, WinnerSlashedCollateral),
      )
    } else {
      used_after_vesting
    }

  let next_status =
    if round + 1 == config.target_members {
      Completed
    } else {
      Active {
        round: round + 1,
        round_deadline_ms: now_upper + config.round_duration_ms,
      }
    }

  let next_datum =
    CircleDatum {
      ..datum,
      status: next_status,
      members: reset_round_payments(members),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  expect
    expect_circle_continuation(
      tx.outputs,
      out_ix,
      input.output.address,
      circle_policy,
      next_datum,
    )
  used_after_slashed
}

fn validate_settle_all(
  input: Input,
  circle_policy: PolicyId,
  tx: Transaction,
  used: List<Int>,
) -> List<Int> {
  let datum = expect_circle_datum(input, circle_policy)
  expect is_terminal(datum.status)
  expect is_thread_burned(tx, circle_policy, datum.circle_id)

  let used_after_members =
    claim_all_member_exits(
      datum.members,
      0,
      datum.circle_id,
      datum.status,
      datum.config.pot_asset,
      datum.config.collateral_asset,
      datum.config.quota,
      tx.outputs,
      used,
    )

  claim_tagged_ada(
    tx.outputs,
    used_after_members,
    datum.config.creator,
    datum.config.creator_deposit,
    payout_tag_data(datum.circle_id, 0, CreatorDepositReturn),
  )
}

fn claim_all_member_exits(
  members: List<MemberState>,
  ix: Int,
  circle_id: AssetName,
  status: CircleStatus,
  pot_asset: AssetClass,
  col_asset: AssetClass,
  quota: Int,
  outputs: List<Output>,
  used: List<Int>,
) -> List<Int> {
  when members is {
    [] -> used
    [member, ..rest] -> {
      let (pot_refund, col_refund) =
        claimable_exit_amounts(status, quota, member)
      let next_used =
        if pot_refund > 0 || col_refund > 0 {
          claim_tagged_payout(
            outputs,
            used,
            member.address,
            pot_asset,
            pot_refund,
            col_asset,
            col_refund,
            payout_tag_data(circle_id, ix, ExitRefund),
          )
        } else {
          used
        }
      claim_all_member_exits(
        rest,
        ix + 1,
        circle_id,
        status,
        pot_asset,
        col_asset,
        quota,
        outputs,
        next_used,
      )
    }
  }
}
