# RotaVault Security Model and Threat Analysis

This document summarizes the threat model, on-chain defenses, adversarial test coverage, live Cardano Preprod verification, and residual trust assumptions of RotaVault's Plutus V3 validators (`on-chain/`).

## Design Principles

1. **Reuse audited primitives directly.** RotaVault imports `input-output-hk/contracts-library-aiken` (`v0.2.0`) for singleton delayed-apply `settings`, `vesting/linear`, `authorization.is_authorized`, and `withdraw_zero.accept_registration` rather than re-implementing them.
2. **Isolated vesting namespace.** The `linear_vesting` wrapper is parameterized by RotaVault's `settings_policy` (`PolicyId`), giving each deployment a dedicated vesting script address (`addr_test1wp0styda8hawj5fdx0vaju06s7e45ucppdf3nqjgfhlmccc4a7d44` on `preprod`) so vesting UTxOs from unrelated ContractsLibrary protocols can never collide with RotaVault streams.
3. **Exact value conservation.** Every continuing transition verifies strict equality (`cont.value == expected_vault_value(own_policy, next_datum)`), blocking silent value leaks, token injection, and unrecorded surplus.
4. **Zero dead states.** Every non-terminal state has a reachable permissionless path to burn the circle thread NFT and return remaining funds, including expired recruitment, missed installments, partial-bond insolvency, and individual pull withdrawals.
5. **Defense in depth against governance changes.** Circle rules and the protocol `fee_bps` are snapshotted immutably at creation time, `fee_bps` is hard-capped at `1000` (10%), and the singleton `settings` multivalidator permanently disables `Close` and `Burn`.

## Verification Summary

| Layer | Suite | Scope & Result |
|---|---|---|
| **On-chain (Aiken `v1.1.24`, Plutus V3)** | `just test-on-chain` (`on-chain/validators/rotavault.test.ak`) | **48 / 48 tests passed (147 checks):** 16 lifecycle & invariant tests, **31 explicit adversarial attack rejections**, and **1 fuzz property** (100 iterations verifying `fee + instant + vested == total_pot` without lovelace loss). |
| **Off-chain (MeshJS `2.0.1`, Vitest)** | `just test-off-chain` (`off-chain/src/contract.test.ts`) | **8 / 8 unit tests passed:** CIP-57 blueprint loading, parameterized script derivation uniqueness across seeds, codec round-trips across all 5 circle states, `deriveCircleId`, and integer payout conservation. |
| **Local Devnet E2E (Yaci DevKit `0.12`)** | `CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration` | **2 / 2 suites, 9 / 9 real-ledger tests passed:** full Settings bootstrap, Conway `withdraw-0` stake registration, CIP-33 reference script publishing, 3-member circle with 30% vesting, premature slash rejection, overdue `SlashDefault`, `DisburseRound`, `SettleAllExits`, `linear_vesting` claim, `Leave`/`CancelCircle`, and `LiquidateInsolvent`/`ClaimExit`. |
| **Live Cardano Preprod** | `deployments/preprod-proof.json` | **20+ multi-wallet transactions confirmed on Preprod** across every lifecycle transition + **2 forged adversarial transactions rejected by Plutus V3 script evaluation**. |

## Threat Matrix (31 Adversarial Tests + Fuzz Conservation)

| Attack Vector | On-Chain Defense | Validator & Regression Tests |
|---|---|---|
| **Double satisfaction (same circle)** | Non-vesting payouts require an inline `PayoutTag { circle_id, index, kind }` datum, and `claim_distinct_output` refuses matching the same output index twice — even when `treasury == winner`. | `lib/rotavault/utils.ak`, `validators/settlement.ak` · `attack_reject_double_satisfaction_fee_and_winner` |
| **Double satisfaction (cross-circle batch)** | `settlement.withdraw` threads a single `used` output-index accumulator across *every* `DisburseRound` and `SettleAllExits` input spent in the transaction, and each `circle_id` is globally unique. | `validators/settlement.ak` · `attack_reject_cross_circle_fee_reuse` |
| **Withdraw-0 bypass or empty invocation** | `circle.spend` requires `settlement` in `tx.withdrawals` for `DisburseRound`/`SettleAllExits`; `settlement.withdraw` inspects all `Script(circle_policy)` inputs (not only the first) and requires `handled_count >= 1`. | `validators/settlement.ak`, `validators/circle.ak` · `attack_reject_disburse_without_withdraw_zero`, `attack_reject_empty_withdraw_zero` |
| **Withdraw-0 stake deregistration DoS** | `settlement.publish` delegates to `contracts_library/withdraw_zero.accept_registration`, allowing credential registration and refusing deregistration or delegation. | `validators/settlement.ak` · `settlement_accepts_register_and_rejects_unregister` |
| **Stake-reward redirection** | Full Cardano `Address` values (payment **and** stake credentials) are stored and matched verbatim on `Leave`, `CancelCircle`, `DisburseRound`, `ClaimExit`, `SettleAllExits`, protocol fee outputs, and vesting outputs. | `lib/rotavault/utils.ak`, `validators/settlement.ak` · `attack_reject_stake_credential_redirection` |
| **Vested prize clawback (`locker` hijack)** | `settlement.withdraw` checks inline `VestingDatum` verbatim with both `beneficiary` and `locker` set to the winner's payment credential (`start_time < end_time < recovery_time`), preventing any third party from cancelling unclaimed vested funds. | `validators/settlement.ak`, `validators/linear_vesting.ak` · `attack_reject_tampered_vesting_locker`, `attack_reject_linear_vesting_attacker_cancel` |
| **Config / turn-order mutation** | `circle.spend` and `settlement.withdraw` propagate `..datum` and reject any mutation to `circle_id`, `config`, or `members` ordering after enrollment. | `validators/circle.ak` · `attack_reject_config_mutation_on_contribute` |
| **Unauthorized member actions** | `Join`, `Leave`, `Contribute`, empty `CancelCircle`, and `ClaimExit` enforce `authorization.is_authorized` against the acting member/creator payment credential. | `validators/circle.ak` · `attack_reject_unauthorized_join_without_signature`, `attack_reject_unauthorized_leave_by_other_member`, `attack_reject_cancel_empty_by_non_creator`, `attack_reject_leave_without_refund_output` |
| **Duplicate enrollment or double contribution** | `Join` checks `!has_member_credential(members, member)`; `Contribute` requires the member's `paid_this_round` flag to be `False` and verifies exact value delta. | `validators/circle.ak` · `attack_reject_duplicate_member_join`, `attack_reject_double_contribute_same_round`, `attack_reject_underpaid_contribute_value` |
| **Wrongful slash or premature liquidation** | `SlashDefault` rejects already-paid members and requires finite lower validity bound strictly past `round_deadline_ms`; `LiquidateInsolvent` rejects members who still hold `collateral_remaining >= slash_per_quota`. | `validators/circle.ak` · `attack_reject_premature_slash`, `attack_reject_unbounded_slash_range`, `attack_reject_slash_already_paid_member`, `attack_reject_liquidate_solvent_member` |
| **Premature or misdirected disbursement** | `DisburseRound` requires every member to be covered (`all_paid`) and pays strictly `members[current_round]` as winner. | `validators/settlement.ak` · `attack_reject_disburse_before_all_members_covered`, `attack_reject_disburse_wrong_round_winner` |
| **Time-bound spoofing & premature cancel** | `CreateCircle`, `Join`, and `DisburseRound` require a finite upper bound; non-empty `CancelCircle` requires `now > join_deadline_ms`. | `lib/rotavault/utils.ak`, `validators/circle.ak` · `attack_reject_join_after_deadline`, `attack_reject_premature_cancel_with_members` |
| **Thread NFT forgery, double mint, or illegal burn** | `CreateCircle` consumes `seed_utxo`, derives `circle_id = blake2b_256(cbor.serialise(seed_utxo))`, and mints `+1`. `BurnCircles` allows `-1` only for thread NFTs actively spent from `Script(circle_policy)` under terminal paths; continuing transitions forbid burning the NFT. | `validators/circle.ak` · `attack_reject_multi_mint_thread_nft`, `attack_reject_burn_external_circle_nft`, `attack_reject_spend_contribute_burning_nft`, `attack_reject_settle_all_exits_without_burning_nft` |
| **Creator deposit theft & double exit** | Terminal closure (`SettleAllExits` and final `ClaimExit`) enforces exact creator deposit return (`PayoutTag`), and `ClaimExit` marks exited members irreversibly. | `validators/circle.ak`, `validators/settlement.ak` · `attack_reject_double_claim_exit`, `attack_reject_final_claim_exit_without_creator_deposit`, `attack_reject_settle_all_exits_missing_creator_deposit` |
| **Min-UTxO lockup / rounding dust** | `validate_circle_config` enforces `collateral_bond % slash_per_quota == 0` and ensures ADA quotas, fees, instant shares, and vested shares are either `0` or `>= min_output_ada`. Integer division remainders flow to the winner's instant payout. | `lib/rotavault/utils.ak` · `attack_reject_sub_min_utxo_fee_circle`, `prop_payout_split_conserves_value` |
| **Singleton settings destruction, unauthorized proposal, or premature apply** | `settings` rejects `Close`/`Burn`, caps `fee_bps <= 1000`, validates signer authorization for `Propose`, and enforces `apply_delay` before `Apply`. | `validators/settings.ak` · `settings_close_permanently_disabled`, `settings_rejects_fee_above_cap`, `attack_reject_settings_unauthorized_propose`, `attack_reject_settings_premature_apply` |
| **Partial-bond insolvency freeze** | When `collateral_remaining < slash_per_quota` past deadline, `LiquidateInsolvent` routes residual bond + slashed collateral strictly away from the defaulter and enters `WindingDown` so honest members recover both their aborted-round deposit and remaining bond. | `validators/circle.ak` · `liquidate_insolvent_round_zero_routes_bonus_away_from_defaulter` |
| **Unbounded datum / 16 KB tx limit & reference-script injection** | `max_members` is hard-capped at `12`, and all continuing, payout, and vesting outputs enforce `reference_script == None`. | `lib/rotavault/types.ak`, `lib/rotavault/utils.ak`, `validators/settlement.ak` |
| **Arbitrary UTxO spam at script address** | Spending requires `expect_single_policy_nft`; `RotaVaultReader.fetchCircles()` ignores any UTxO lacking a valid `circle_policy` thread NFT matching `datum.circleId`. | `validators/circle.ak`, `off-chain/src/contract.ts` |

## Live Cardano Preprod Verification & Refused Attacks

Recorded in [`deployments/preprod-proof.json`](../deployments/preprod-proof.json):

- **Honest multi-wallet flows confirmed on Preprod:**
  - Full circle with overdue `SlashDefault` (`1acb3580…`) → `withdraw-0` `DisburseRound` (`0068eecf…`) → `Completed` (`82a45e8d…`) → `SettleAllExits` + NFT burn (`f2e8e50c…`).
  - Partial-bond insolvency `SlashDefault` (`c77a8991…`) → `LiquidateInsolvent` (`1ca7cdb5…`) → `WindingDown` `SettleAllExits` + NFT burn (`2aab0d47…`).
  - Live 7-day `linear_vesting` stream on RotaVault's isolated address (`56929f80…`) and empty-circle `CancelCircle` + NFT burn (`37a41b72…`).
- **Adversarial transactions rejected directly by Plutus V3 evaluation on Preprod:**
  1. **`premature_slash_default`** — attempting `SlashDefault` prior to `round_deadline_ms` was refused at `Spend[0]`.
  2. **`unauthorized_double_contribute`** — attempting a duplicate `Contribute` on an already-covered member was refused at `Spend[1]`.

## Residual Trust Assumptions & Mainnet Hardening Checklist

- **Mode A (partial collateral):** Designed for groups with off-chain social accountability. If an early winner defaults more times than `collateral_bond / slash_per_quota`, previously disbursed rounds remain with that recipient while all remaining deposits are safely unwound via `LiquidateInsolvent`. Trustless cohorts of strangers should use Mode B (`collateral_bond = (target_members - 1) * slash_per_quota`).
- **Cross-asset valuation:** In cross-asset circles (e.g. ADA bond backing a stablecoin pot), `slash_per_quota` is fixed immutably at creation time without price oracles. Sharp exchange-rate drops can reduce effective coverage below one quota.
- **Settings admin credentials:** On `preprod`, a single deployer key controls `propose_auth` and `apply_auth` with a delayed apply window. Before mainnet launch, point both credentials to a multisig or DAO script (supported without validator changes via `contracts_library/authorization`).
- **Pre-mainnet external audit:** RotaVault has unit, adversarial, fuzz, Yaci DevKit end-to-end, and live Preprod tests, but has **not** undergone an independent third-party security audit yet. Do not deploy to Mainnet with real user funds prior to an external audit.
