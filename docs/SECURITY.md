# RotaVault Security Model and Threat Analysis

This document summarizes the threat model, on-chain defenses, test coverage, and
residual trust assumptions of RotaVault's Plutus V3 validators (`on-chain/`).

## Design Principles

1. **Reuse audited primitives directly.** RotaVault imports
   `input-output-hk/contracts-library-aiken` (`v0.2.0`) for singleton
   delayed-apply `settings`, `vesting/linear`, `authorization.is_authorized`,
   and `withdraw_zero.accept_registration` rather than re-implementing them.
2. **Exact value conservation.** Every continuing transition verifies strict
   equality (`cont.value == expected_vault_value(own_policy, next_datum)`),
   blocking silent value leaks, token injection, and unrecorded surplus.
3. **Zero dead states.** Every non-terminal state has a reachable path to burn
   the circle thread NFT and return remaining funds, including expired
   recruitment, missed installments, partial-bond insolvency, and individual
   pull withdrawals.
4. **Defense in depth against governance changes.** Circle rules and the
   protocol `fee_bps` are snapshotted at creation time, and the singleton
   `settings` multivalidator disables `Close` and `Burn` permanently.

## Threat Matrix

| Attack Vector | On-Chain Defense | Relevant File / Test |
|---|---|---|
| **Double satisfaction (same circle)** | Every non-vesting payout requires an inline `PayoutTag { circle_id, index, kind }` datum, and `claim_distinct_output` refuses matching the same output index twice — even when `treasury == winner`. | `lib/rotavault/utils.ak`, `validators/settlement.ak` (`attack_reject_double_satisfaction_fee_and_winner`) |
| **Double satisfaction (cross-circle batch)** | `settlement.withdraw` threads a single `used` output-index accumulator across *every* `DisburseRound` and `SettleAllExits` input spent in the transaction, and each `circle_id` is globally unique. | `validators/settlement.ak` (`attack_reject_cross_circle_fee_reuse`) |
| **Withdraw-0 multi-spend bypass** | Following ContractsLibrary's `authorization.ak` warning, `settlement.withdraw` inspects all `Script(circle_policy)` inputs in `tx.inputs` (not just the first) and requires at least one handled spend (`handled_count >= 1`). | `validators/settlement.ak`, `validators/circle.ak` (`attack_reject_disburse_without_withdraw_zero`, `attack_reject_empty_withdraw_zero`) |
| **Withdraw-0 stake deregistration DoS** | `settlement.publish` delegates to `contracts_library/withdraw_zero.accept_registration`, allowing credential registration and refusing deregistration or delegation. | `validators/settlement.ak` (`settlement_accepts_register_and_rejects_unregister`) |
| **Stake-reward redirection** | Full Cardano `Address` values (payment **and** stake credentials) are stored and matched verbatim on `Leave`, `CancelCircle`, `DisburseRound`, `ClaimExit`, `SettleAllExits`, protocol fee outputs, and vesting outputs. | `lib/rotavault/utils.ak`, `validators/settlement.ak` (`attack_reject_stake_credential_redirection`) |
| **Vested prize clawback (`locker` hijack)** | `settlement.withdraw` checks the inline `VestingDatum` verbatim and sets both `beneficiary` and `locker` to the winner's payment credential with `start_time < end_time < recovery_time`, preventing any admin or creator from cancelling unclaimed vested payouts. | `validators/settlement.ak` (`attack_reject_tampered_vesting_locker`, `disburse_round_with_vesting_and_claim`) |
| **Config / turn-order mutation** | `circle.spend` and `settlement.withdraw` propagate `..datum` and reject any change to `circle_id`, `config`, or `members` order after enrollment. | `validators/circle.ak` (`attack_reject_config_mutation_on_contribute`) |
| **Duplicate enrollment** | `Join` checks `!has_member_credential(members, member)` on payment credentials and requires the joining member's signature via `authorization.is_authorized`. | `validators/circle.ak` (`attack_reject_duplicate_member_join`) |
| **Time-bound spoofing** | `CreateCircle`, `Join`, and `DisburseRound` require a finite validity upper bound; expired `CancelCircle`, `SlashDefault`, and `LiquidateInsolvent` require a finite lower bound strictly past the deadline. | `lib/rotavault/utils.ak`, `validators/circle.ak` (`attack_reject_join_after_deadline`, `attack_reject_premature_slash`, `attack_reject_unbounded_slash_range`) |
| **Min-UTxO lockup / rounding dust** | `validate_circle_config` enforces `collateral_bond % slash_per_quota == 0` and ensures ADA quotas, fees, instant shares, and vested shares are either `0` or `>= min_output_ada`. Fee and vesting calculations floor via integer division with remainders flowing to the winner's instant payout. | `lib/rotavault/utils.ak` (`attack_reject_sub_min_utxo_fee_circle`, `prop_payout_split_conserves_value`) |
| **Thread NFT forgery or premature burn** | `CreateCircle` consumes `seed_utxo`, derives `circle_id = blake2b_256(cbor.serialise(seed_utxo))`, and mints strictly `+1`. `BurnCircles` allows `-1` only for thread NFTs actively spent from `Script(circle_policy)` under terminal paths (`CancelCircle`, final `ClaimExit`, `SettleAllExits`). | `validators/circle.ak` (`attack_reject_multi_mint_thread_nft`, `cancel_empty_circle_burns_nft_and_returns_deposit`) |
| **Singleton settings destruction / fee rug** | `settings` rejects `Close` and `Burn` unconditionally, hard-caps `fee_bps <= 1000` (10%), enforces `apply_delay >= 0` with `Propose`/`Apply`, and `circle` snapshots `fee_bps` at creation time. | `validators/settings.ak`, `lib/rotavault/utils.ak` (`settings_close_permanently_disabled`, `settings_rejects_fee_above_cap`, `settings_propose_and_apply_delayed`) |
| **Partial-bond insolvency freeze** | When `collateral_remaining < slash_per_quota` past deadline, `LiquidateInsolvent` zeroes residual bond + slashed collateral (crediting an index strictly distinct from the defaulter) and enters `WindingDown`, letting members who already paid the aborted round recover both their quota and remaining collateral. | `validators/circle.ak` (`liquidate_insolvent_round_zero_routes_bonus_away_from_defaulter`) |
| **Batch exit griefing** | If `SettleAllExits` is ever undesirable, every terminal state also permits `ClaimExit` (individual pull withdrawal) with the final exit burning the thread NFT and returning `creator_deposit`. | `validators/circle.ak` (`attack_reject_double_claim_exit`) |
| **Unbounded datum / 16 KB tx limit** | `max_members` is hard-capped at `12` in `validate_protocol_settings`, bounding datum size and payout output count tightly across all lifecycle steps. | `lib/rotavault/types.ak`, `lib/rotavault/utils.ak` |
| **Arbitrary UTxO spam at script address** | Spending requires `expect_single_policy_nft`; `RotaVaultReader.fetchCircles()` ignores any UTxO lacking a valid `circle_policy` thread NFT matching `datum.circleId`. | `validators/circle.ak`, `off-chain/src/contract.ts` |
| **Reference script injection** | All vault continuations, payout outputs, and vesting outputs enforce `reference_script == None`. | `lib/rotavault/utils.ak`, `validators/settlement.ak` |

## Residual Trust Assumptions & Mainnet Hardening Checklist

- **Mode A (partial collateral):** Designed for groups with off-chain social accountability. If an early winner defaults more times than `collateral_bond / slash_per_quota`, previously disbursed rounds remain with that recipient while remaining deposits are safely unwound via `LiquidateInsolvent`. Trustless cohorts should use Mode B (`collateral_bond = (target_members - 1) * slash_per_quota`).
- **Cross-asset valuation:** In cross-asset circles (e.g. ADA collateral backing a stablecoin pot), `slash_per_quota` is fixed immutably at creation time without price feeds. Sharp exchange-rate drops can reduce effective coverage below one quota.
- **Settings admin credentials:** On `preprod`, a single deployer key controls `propose_auth` and `apply_auth` with a delayed apply window. Before mainnet launch, point both credentials to a multisig or DAO script (supported without validator changes via `contracts_library/authorization`).
- **Pre-mainnet audit:** RotaVault has unit, adversarial, fuzz, and Yaci DevKit end-to-end tests, not an independent third-party smart contract audit yet.
