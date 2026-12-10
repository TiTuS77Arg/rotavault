//// RotaVault rotating savings circle (ROSCA) multivalidator (mint + spend).
////
//// Uses a single shared policy id (`circle_policy`) where each circle's unique
//// thread-NFT asset name equals `blake2b_256(cbor.serialise(seed_utxo))`.
//// Multi-output settlement transitions (`DisburseRound` and `SettleAllExits`)
//// delegate full validation to the registered `settlement` withdraw-0 script
//// referenced in ContractsLibrary's singleton `Settings` UTxO.

use aiken/collection/dict
use aiken/collection/list
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId, quantity_of, tokens}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, find_input,
}
use contracts_library/authorization.{is_authorized}
use rotavault/types.{
  Active, BurnCircles, CancelCircle, Cancelled, CircleDatum, CircleMintRedeemer,
  CircleRedeemer, ClaimExit, Contribute, CreateCircle, CreatorDepositReturn,
  DisburseRound, ExitRefund, Join, Leave, LeaveRefund, LiquidateInsolvent,
  MemberState, Recruiting, SettleAllExits, SlashDefault, WindingDown,
}
use rotavault/utils.{
  all_exits_settled, append_member, claim_tagged_ada, claim_tagged_payout,
  claimable_exit_amounts, derive_circle_id, expect_circle_continuation,
  expect_single_policy_nft, expected_vault_value, finite_lower, finite_upper,
  has_member_credential, is_terminal, is_thread_burned, payout_tag_data,
  read_protocol_settings, remove_member_at, update_member_at,
  validate_circle_config, valid_vkey_address,
}

validator circle(settings_policy: PolicyId, settings_token_name: AssetName) {
  mint(redeemer: CircleMintRedeemer, own_policy: PolicyId, tx: Transaction) {
    let minted_pairs =
      tx.mint
        |> tokens(own_policy)
        |> dict.to_pairs()

    when redeemer is {
      CreateCircle { seed_utxo, out_ix } -> {
        let ps =
          read_protocol_settings(tx, settings_policy, settings_token_name)
        expect ps.vesting_script_hash != own_policy
        expect ps.settlement_script_hash != own_policy
        expect Some(_) = find_input(tx.inputs, seed_utxo)

        let circle_id = derive_circle_id(seed_utxo)
        expect [Pair(minted_name, 1)] = minted_pairs
        expect minted_name == circle_id

        let now_upper = finite_upper(tx.validity_range)
        expect Some(out) = list.at(tx.outputs, out_ix)
        expect Output {
          address: out_addr,
          value: out_value,
          datum: InlineDatum(raw_datum),
          reference_script: None,
        } = out
        expect out_addr.payment_credential == Script(own_policy)
        expect datum: CircleDatum = raw_datum

        and {
          datum.circle_id == circle_id,
          validate_circle_config(datum.config, ps, now_upper),
          datum.status == Recruiting,
          datum.members == [],
          datum.round_pot_collected == 0,
          datum.round_slashed_collateral == 0,
          out_value == expected_vault_value(own_policy, datum),
        }
      }

      // Burning is allowed only for thread NFTs actively spent from this
      // script address in the same transaction; terminal rules live in `spend`.
      BurnCircles ->
        minted_pairs != [] && list.all(
          minted_pairs,
          fn(pair) {
            let Pair(circle_id, qty) = pair
            qty == -1 && list.any(
              tx.inputs,
              fn(input) {
                input.output.address.payment_credential == Script(own_policy) && quantity_of(
                  input.output.value,
                  own_policy,
                  circle_id,
                ) == 1
              },
            )
          },
        )
    }
  }

  spend(
    datum_opt: Option<CircleDatum>,
    redeemer: CircleRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    expect Script(own_policy) = own_input.output.address.payment_credential
    let own_address = own_input.output.address
    let thread_id = expect_single_policy_nft(own_input.output.value, own_policy)
    expect thread_id == datum.circle_id

    let CircleDatum {
      circle_id,
      config,
      status,
      members,
      round_pot_collected,
      round_slashed_collateral,
    } = datum

    when redeemer is {
      Join { member, out_ix } -> {
        expect status == Recruiting
        let now_upper = finite_upper(tx.validity_range)
        expect now_upper <= config.join_deadline_ms
        expect valid_vkey_address(member)
        expect
          is_authorized(
            member.payment_credential,
            tx.extra_signatories,
            tx.withdrawals,
          )
        expect !has_member_credential(members, member)

        let new_member =
          MemberState {
            address: member,
            collateral_remaining: config.collateral_bond,
            paid_current_round: False,
            defaults_count: 0,
          }
        let next_members = append_member(members, new_member)
        let next_count = list.length(next_members)
        expect next_count <= config.target_members

        let next_status =
          if next_count == config.target_members {
            Active {
              round: 0,
              round_deadline_ms: now_upper + config.round_duration_ms,
            }
          } else {
            Recruiting
          }

        let next_datum =
          CircleDatum { ..datum, status: next_status, members: next_members }
        expect_circle_continuation(
          tx.outputs,
          out_ix,
          own_address,
          own_policy,
          next_datum,
        )
      }

      Leave { member_index, out_ix } -> {
        expect status == Recruiting
        let (removed, remaining) = remove_member_at(members, member_index)
        expect
          is_authorized(
            removed.address.payment_credential,
            tx.extra_signatories,
            tx.withdrawals,
          )

        let next_datum = CircleDatum { ..datum, members: remaining }
        let tag = payout_tag_data(circle_id, member_index, LeaveRefund)
        expect [_, ..] =
          claim_tagged_payout(
            tx.outputs,
            [out_ix],
            removed.address,
            config.pot_asset,
            0,
            config.collateral_asset,
            removed.collateral_remaining,
            tag,
          )
        expect_circle_continuation(
          tx.outputs,
          out_ix,
          own_address,
          own_policy,
          next_datum,
        )
      }

      CancelCircle { out_ix } -> {
        expect status == Recruiting
        if members == [] {
          expect
            is_authorized(
              config.creator.payment_credential,
              tx.extra_signatories,
              tx.withdrawals,
            )
          let tag = payout_tag_data(circle_id, 0, CreatorDepositReturn)
          expect [_, ..] =
            claim_tagged_ada(
              tx.outputs,
              [],
              config.creator,
              config.creator_deposit,
              tag,
            )
          is_thread_burned(tx, own_policy, circle_id)
        } else {
          let now_lower = finite_lower(tx.validity_range)
          expect now_lower > config.join_deadline_ms
          let next_datum = CircleDatum { ..datum, status: Cancelled }
          expect_circle_continuation(
            tx.outputs,
            out_ix,
            own_address,
            own_policy,
            next_datum,
          )
        }
      }

      Contribute { member_index, out_ix } -> {
        expect Active { .. } = status
        let (member, next_members) =
          update_member_at(
            members,
            member_index,
            fn(m) { MemberState { ..m, paid_current_round: True } },
          )
        expect !member.paid_current_round
        expect
          is_authorized(
            member.address.payment_credential,
            tx.extra_signatories,
            tx.withdrawals,
          )

        let next_datum =
          CircleDatum {
            ..datum,
            members: next_members,
            round_pot_collected: round_pot_collected + config.quota,
          }
        expect_circle_continuation(
          tx.outputs,
          out_ix,
          own_address,
          own_policy,
          next_datum,
        )
      }

      SlashDefault { member_index, out_ix } -> {
        expect Active { round_deadline_ms, .. } = status
        let now_lower = finite_lower(tx.validity_range)
        expect now_lower > round_deadline_ms

        let (member, next_members) =
          update_member_at(
            members,
            member_index,
            fn(m) {
              MemberState {
                ..m,
                collateral_remaining: m.collateral_remaining - config.slash_per_quota,
                paid_current_round: True,
                defaults_count: m.defaults_count + 1,
              }
            },
          )
        expect !member.paid_current_round
        expect member.collateral_remaining >= config.slash_per_quota

        let (next_pot, next_slashed) =
          if config.pot_asset == config.collateral_asset {
            (round_pot_collected + config.quota, round_slashed_collateral)
          } else {
            (
              round_pot_collected,
              round_slashed_collateral + config.slash_per_quota,
            )
          }

        let next_datum =
          CircleDatum {
            ..datum,
            members: next_members,
            round_pot_collected: next_pot,
            round_slashed_collateral: next_slashed,
          }
        expect_circle_continuation(
          tx.outputs,
          out_ix,
          own_address,
          own_policy,
          next_datum,
        )
      }

      LiquidateInsolvent { member_index, out_ix } -> {
        expect Active { round, round_deadline_ms } = status
        let now_lower = finite_lower(tx.validity_range)
        expect now_lower > round_deadline_ms

        let (defaulter, after_zero) =
          update_member_at(
            members,
            member_index,
            fn(m) {
              MemberState {
                ..m,
                collateral_remaining: 0,
                defaults_count: m.defaults_count + 1,
              }
            },
          )
        expect !defaulter.paid_current_round
        expect defaulter.collateral_remaining < config.slash_per_quota

        let bonus = defaulter.collateral_remaining + round_slashed_collateral
        let beneficiary_index =
          if member_index != round {
            round
          } else if round != 0 {
            0
          } else {
            1
          }
        let (_, next_members) =
          update_member_at(
            after_zero,
            beneficiary_index,
            fn(m) {
              MemberState {
                ..m,
                collateral_remaining: m.collateral_remaining + bonus,
              }
            },
          )

        let next_datum =
          CircleDatum {
            ..datum,
            status: WindingDown { failed_round: round },
            members: next_members,
            round_slashed_collateral: 0,
          }
        expect_circle_continuation(
          tx.outputs,
          out_ix,
          own_address,
          own_policy,
          next_datum,
        )
      }

      ClaimExit { member_index, out_ix } -> {
        expect is_terminal(status)
        let (member, next_members) =
          update_member_at(
            members,
            member_index,
            fn(m) {
              MemberState {
                ..m,
                collateral_remaining: 0,
                paid_current_round: False,
              }
            },
          )
        expect
          is_authorized(
            member.address.payment_credential,
            tx.extra_signatories,
            tx.withdrawals,
          )
        let (pot_refund, col_refund) =
          claimable_exit_amounts(status, config.quota, member)
        expect pot_refund > 0 || col_refund > 0

        let exit_tag = payout_tag_data(circle_id, member_index, ExitRefund)
        let fully_settled =
          all_exits_settled(status, config.quota, next_members)

        if fully_settled {
          let used =
            claim_tagged_payout(
              tx.outputs,
              [],
              member.address,
              config.pot_asset,
              pot_refund,
              config.collateral_asset,
              col_refund,
              exit_tag,
            )
          let deposit_tag =
            payout_tag_data(circle_id, 0, CreatorDepositReturn)
          expect [_, ..] =
            claim_tagged_ada(
              tx.outputs,
              used,
              config.creator,
              config.creator_deposit,
              deposit_tag,
            )
          is_thread_burned(tx, own_policy, circle_id)
        } else {
          expect [_, ..] =
            claim_tagged_payout(
              tx.outputs,
              [out_ix],
              member.address,
              config.pot_asset,
              pot_refund,
              config.collateral_asset,
              col_refund,
              exit_tag,
            )
          let next_datum =
            CircleDatum {
              ..datum,
              members: next_members,
              round_pot_collected: round_pot_collected - pot_refund,
            }
          expect_circle_continuation(
            tx.outputs,
            out_ix,
            own_address,
            own_policy,
            next_datum,
          )
        }
      }

      // Full multi-output verification (including cross-circle distinct output
      // matching) runs once in the registered `settlement` withdraw-0 handler.
      DisburseRound { .. } | SettleAllExits -> {
        let ps =
          read_protocol_settings(tx, settings_policy, settings_token_name)
        is_authorized(
          Script(ps.settlement_script_hash),
          tx.extra_signatories,
          tx.withdrawals,
        )
      }
    }
  }

  else(_) {
    fail
  }
}
