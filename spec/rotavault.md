# RotaVault protocol specification

## Overview

**RotaVault** is a non-custodial rotating savings circle (**ROSCA** — *tanda*,
*pasanaku*, *consórcio*, *junta*, *natillera*, *susu*, *chama*) protocol on
Cardano (Plutus V3 / Aiken).

A bounded group of `N` distinct participants (`min_members <= N <= max_members`,
hard-capped at `12`) locks an immutable collateral bond `collateral_bond` in
`collateral_asset` and contributes a fixed periodic `quota` in `pot_asset`. In
each round `r` (`0 <= r < N`), once every member has either contributed or had
their collateral slashed after `round_deadline_ms`, anyone may trigger
disbursement of that round's pot (minus the protocol fee snapshotted from
global `Settings`) to `members[r]`. Optionally, a fixed fraction `vesting_bps`
(`0..=8000`) of the net payout locks directly into **ContractsLibrary**'s linear
vesting validator for the winner.

RotaVault is **fully deterministic**: it relies on no external price oracles,
no trusted arbitrators, and no on-chain randomness (payout order matches join
order). It supports two collateral models with the same validators:

1. **Community / Partial Bond Mode:** `collateral_bond` equals a small integer
   multiple of `quota` (e.g. `1x` or `2x`) for trusted communities. A missed
   payment is automatically covered via permissionless slashing; if a member
   becomes insolvent (`collateral_remaining < slash_per_quota`), anyone triggers
   `LiquidateInsolvent` so contributors of the unfinished round reclaim their
   current-round quota plus remaining collateral cleanly with no trapped funds.
2. **Full / Cross-Asset Mode:** `collateral_bond = (N - 1) * slash_per_quota`,
   allowing trustless circles (including locking ADA as collateral while
   rotating a Cardano native asset such as a stablecoin).

## Actors

| Actor | Role |
|---|---|
| Protocol Admin | Holds `propose_auth` / `apply_auth` credentials on `settings`; launches the global `Settings` UTxO and submits delayed-apply parameter updates. Cannot destroy `Settings` (`Close`/`Burn` disabled) or retroactively change `fee_bps` of active circles (snapshotted at creation); in v1 `settlement_script_hash`, `vesting_script_hash`, and `treasury` are read live from `Settings` (subject to `apply_delay`), and v2 snapshots script hashes into `CircleConfig` alongside multisig/DAO governance. |
| Creator | Initializes a new circle by supplying a seed UTxO, an immutable `CircleConfig`, and a refundable `creator_deposit` covering Cardano's minimum UTxO ADA for the vault. Reclaims `creator_deposit` when the circle NFT is burned. |
| Member | Joins a `Recruiting` circle by signing and locking `collateral_bond`, may `Leave` before activation, pays `quota` during each `Active` round, receives the round payout on turn `r`, claims any vested tranche from `linear_vesting`, and withdraws remaining collateral once terminal. |
| Keeper (Anyone) | Permissionless caller who triggers expired `CancelCircle`, overdue `SlashDefault`, overdue `LiquidateInsolvent`, ready `DisburseRound`, or batch `SettleAllExits`. |

## Assets

- **Settings NFT:** Single token `settings_token_name` minted once under
  `settings` (`settings_policy`), permanently locked at `Script(settings_policy)`
  with no `Close`/`Burn` path enabled so active circles can never be bricked.
- **Circle Thread NFT:** Unique token per circle minted under the shared
  `circle` policy (`circle_policy`). Its `asset_name` (`circle_id`) is
  `blake2b_256(cbor.serialise(seed_utxo_ref))`. Every valid circle UTxO lives
  at `Script(circle_policy)` and carries exactly `1` thread NFT; it is burned
  (`-1`) only once all member liabilities reach `0` and `creator_deposit` is
  returned.
- **Pot asset (`pot_asset`):** `AssetClass { policy_id, asset_name }` used for
  periodic `quota` contributions (`(#"", #"")` denotes ADA / lovelace).
- **Collateral asset (`collateral_asset`):** `AssetClass` used for member
  security bonds (may equal or differ from `pot_asset`).

## Reuse of ContractsLibrary (`v0.2.0`)

RotaVault imports `input-output-hk/contracts-library-aiken` directly:

- `contracts_library/settings/{reference, types, utils}` — one-shot settings
  NFT with delayed-apply governance (`Propose` / `Apply`) and `get_settings_datum`.
- `contracts_library/vesting/{linear, types}` — `linear_vesting` claim/cancel
  validation and `VestingDatum` / `VestedAsset` for optional streamed payouts.
- `contracts_library/authorization` — pluggable `is_authorized` credential check
  for signatures and withdraw-0 script invocation.
- `contracts_library/withdraw_zero` — `accept_registration` policy keeping the
  `settlement` stake credential permanently registered.

## Validators and Parameter Dependency DAG

1. `settings(seed_utxo, propose_auth, apply_auth, apply_delay, settings_token_name)` → `settings_policy`.
2. `linear_vesting(settings_policy)` → `vesting_script_hash`.
3. `circle(settings_policy, settings_token_name)` → `circle_policy`.
4. `settlement(circle_policy, settings_policy, settings_token_name)` → `settlement_script_hash`.
5. Launch `settings` UTxO containing `ProtocolSettings` referencing
   `vesting_script_hash` and `settlement_script_hash`.

No circular script hashes exist.

### 1. `linear_vesting` (spend)

Parameter:
- `_settings_policy: PolicyId` (domains the script hash per RotaVault deployment so each instance holds its own isolated vesting address).

Thin wrapper forwarding `Claim` to `linear.validate_claim` and `Cancel` to
`linear.validate_cancel`. When RotaVault creates a vesting output during
`DisburseRound`, both `beneficiary` and `locker` are set to the winner's
payment credential (`start_time < end_time < recovery_time`), so no third party
can ever cancel or reclaim an unclaimed vested prize.

### 2. `settings` (multivalidator: mint + spend)

Parameters:
- `seed_utxo: OutputReference`
- `propose_auth: Credential`
- `apply_auth: Credential`
- `apply_delay: Int` (must satisfy `apply_delay >= 0`)
- `settings_token_name: AssetName`

Datum: `SettingsDatum { current: Data, next: Option<Data>, next_apply: Option<Int> }`
where `current` decodes to `ProtocolSettings`:
- `treasury: Address` (28-byte payment key hash)
- `fee_bps: Int` (`0 <= fee_bps <= 1000`, hard-capped at 10%)
- `min_members: Int` (`>= 2`)
- `max_members: Int` (`min_members <= max_members <= 12`)
- `min_quota: Int` (`> 0`)
- `min_output_ada: Int` (`>= 2_000_000`)
- `vesting_script_hash: ScriptHash` (28 bytes)
- `settlement_script_hash: ScriptHash` (28 bytes)

Rules:
- `mint`: `Mint { out_ix }` delegates to `reference.reference_mint` with
  `validate_protocol_settings`. `Burn` always fails.
- `spend`: `Propose { out_ix }` and `Apply { out_ix }` delegate to
  `reference.reference_spend` (with `apply_delay >= 0` enforced). `Close` always
  fails so the shared reference UTxO cannot be permanently destroyed while
  circles depend on it.

### 3. `circle` (multivalidator: mint + spend)

Parameters:
- `settings_policy: PolicyId`
- `settings_token_name: AssetName`

`mint` redeemer: `CircleMintRedeemer`:
- `CreateCircle { seed_utxo: OutputReference, out_ix: Int }`:
  - Reads `ProtocolSettings` from the `settings` reference input.
  - Consumes `seed_utxo`.
  - Computes `circle_id = blake2b_256(cbor.serialise(seed_utxo))`.
  - Mints strictly `+1` `(circle_policy, circle_id)`.
  - Verifies `outputs[out_ix]` is at `Script(circle_policy)` with
    `reference_script == None`, clean value holding only `creator_deposit`
    lovelace and the thread NFT, and inline `CircleDatum`:
    - `circle_id` matches the minted asset name.
    - `config.fee_bps == ps.fee_bps` (snapshotted so future fee updates cannot
      retroactively alter active circles or violate min-UTxO checks).
    - `config.creator.payment_credential` is a 28-byte `VerificationKey`.
    - `config.creator_deposit >= ps.min_output_ada`.
    - `ps.min_members <= config.target_members <= ps.max_members`.
    - `config.quota >= ps.min_quota`.
    - `config.collateral_bond > 0` and `config.slash_per_quota > 0`.
    - `config.collateral_bond % config.slash_per_quota == 0` (guarantees no
      residual sub-min-UTxO collateral balance after slashing).
    - If `pot_asset == collateral_asset`, `config.slash_per_quota == config.quota`.
    - If `pot_asset` is ADA, `quota >= ps.min_output_ada`, full-pot fee is `0`
      or `>= ps.min_output_ada`, `instant >= ps.min_output_ada`, and `vested` is
      `0` or `>= ps.min_output_ada`.
    - If `collateral_asset` is ADA, `collateral_bond >= ps.min_output_ada` and
      `slash_per_quota >= ps.min_output_ada`.
    - `config.round_duration_ms > 0`.
    - `0 <= config.vesting_bps <= 8000`; `vesting_duration_ms > 0` iff
      `vesting_bps > 0`.
    - Validity range has a finite upper bound strictly less than
      `config.join_deadline_ms`.
    - `status == Recruiting`, `members == []`, `round_pot_collected == 0`,
      `round_slashed_collateral == 0`.
- `BurnCircle { circle_id: AssetName }`:
  - Burns strictly `-1` `(circle_policy, circle_id)`.
  - Requires a circle script input holding `(circle_policy, circle_id)` to be
    spent in the same transaction so the thread token can only be burned via a
    validated terminal `circle.spend` path (`CancelCircle`, `ClaimExit`, or
    `SettleAllExits`).

`spend` redeemer: `CircleRedeemer` (all transitions preserve `circle_id`,
`config`, `own_input.output.address`, the single thread NFT while continuing,
`reference_script == None`, clean vault token composition, and exact vault
value conservation):

| Redeemer | Required Status | Authorization / Time | State Effect |
|---|---|---|---|
| `Join { member, out_ix }` | `Recruiting` | Signed by `member.payment_credential` (`VerificationKey`, 28 bytes); `finite_upper <= join_deadline_ms`; `member.payment_credential` not already enrolled. | Appends `MemberState(member, collateral_bond, False, 0)` and adds `collateral_bond`. If `len == target_members`, enters `Active { round: 0, round_deadline_ms: finite_upper + round_duration_ms }`. |
| `Leave { member_index, out_ix }` | `Recruiting` | Signed by `members[member_index].address.payment_credential`. | Removes `members[member_index]`; requires output to full `member.address` carrying `collateral_bond` tagged `PayoutTag(circle_id, member_index, LeaveRefund)`. |
| `CancelCircle { out_ix }` | `Recruiting` | If `members == []`: signed by `creator.payment_credential`. Otherwise: permissionless with `finite_lower > join_deadline_ms`. | If `members == []`: burns `-1` thread NFT and returns `creator_deposit` to full `creator` address tagged `CreatorDepositReturn`. Otherwise transitions to `Cancelled`. |
| `Contribute { member_index, out_ix }` | `Active` | Signed by `members[member_index].address.payment_credential`; `paid_current_round == False`. | Adds `quota` in `pot_asset`, sets `paid_current_round = True`, increments `round_pot_collected` by `quota`. (Accepted even slightly past deadline if not yet slashed.) |
| `SlashDefault { member_index, out_ix }` | `Active` | Permissionless; `finite_lower > round_deadline_ms`; `paid_current_round == False`; `collateral_remaining >= slash_per_quota`. | Subtracts `slash_per_quota` from `collateral_remaining`, increments `defaults_count`, sets `paid_current_round = True`. Adds `quota` to `round_pot_collected` (same-asset) or `slash_per_quota` to `round_slashed_collateral` (cross-asset). |
| `LiquidateInsolvent { member_index, out_ix }` | `Active` | Permissionless; `finite_lower > round_deadline_ms`; `paid_current_round == False`; `collateral_remaining < slash_per_quota`. | Zeroes defaulter's remaining collateral and `round_slashed_collateral`, crediting their sum to `members[beneficiary_idx].collateral_remaining` (`beneficiary_idx = round` if `member_index != round`, else `0`). Enters `WindingDown { failed_round: round }` keeping `paid_current_round` intact. |
| `DisburseRound { out_ix }` | `Active` | Delegates full check to `settlement` via `authorization.is_authorized(Script(ps.settlement_script_hash), ...)`. Requires `no_other_mint` on `circle_policy`. | Validated in `settlement.withdraw` (see below). |
| `ClaimExit { member_index, out_ix }` | `Completed`, `WindingDown`, `Cancelled` | Signed by `members[member_index].address.payment_credential`; member has non-zero claimable balance. | Zeroes member's `collateral_remaining` and sets `paid_current_round = False`; pays `collateral_remaining` (and `+ quota` in `pot_asset` when `WindingDown` and `paid_current_round` was `True`) to full `member.address` tagged `ExitRefund`. If all members now have zero claimable balance, burns `-1` thread NFT and returns `creator_deposit` tagged `CreatorDepositReturn`; otherwise writes continuation at `out_ix`. |
| `SettleAllExits` | `Completed`, `WindingDown`, `Cancelled` | Delegates full check to `settlement` via `authorization.is_authorized(Script(ps.settlement_script_hash), ...)`. | Validated in `settlement.withdraw` (see below). |

### 4. `settlement` (withdraw-0 + publish stake validator)

Parameters:
- `circle_policy: PolicyId`
- `settings_policy: PolicyId`
- `settings_token_name: AssetName`

Rules:
- `publish`: delegates directly to `withdraw_zero.accept_registration(cert)` so
  the stake credential can be registered and never deregistered.
- `withdraw`: reads `ProtocolSettings` once from the `settings` reference input,
  scans **every** `circle_policy` input spent in `tx.inputs` whose `Spend`
  redeemer is `DisburseRound` or `SettleAllExits`, requires at least one such
  input, and threads a `used_output_indices` list across every circle's payout
  requirements so **no single transaction output can satisfy two payouts**
  (neither within a circle nor across multiple circles settled in the same tx).
  - For `DisburseRound { out_ix }`:
    - Status is `Active { round, .. }` and every member has
      `paid_current_round == True`.
    - Reads finite upper bound `now_upper = finite_upper(validity_range)`.
    - Computes `raw_fee = round_pot_collected * config.fee_bps / 10_000`;
      `fee = 0` if `pot_asset` is ADA and `raw_fee < ps.min_output_ada`, else
      `raw_fee`. `winner_net = round_pot_collected - fee`.
    - Computes `vested = winner_net * config.vesting_bps / 10_000` and
      `instant = winner_net - vested`.
    - Claims distinct outputs (each with `reference_script == None`) for:
      - `ProtocolFee` → full `ps.treasury` address if `fee > 0`, inline datum
        `PayoutTag(circle_id, round, ProtocolFee)`.
      - `WinnerInstant` → full `winner.address` if `instant > 0`, inline datum
        `PayoutTag(circle_id, round, WinnerInstant)`.
      - `linear_vesting` output → `Address(Script(ps.vesting_script_hash), winner.stake_credential)`
        if `vested > 0`, clean value (only ADA and `pot_asset`), inline
        `VestingDatum` with `beneficiary = locker = winner.payment_credential`,
        `vesting = [VestedAsset(pot_asset.policy_id, pot_asset.asset_name, vested)]`,
        `start_time = now_upper`, `end_time = now_upper + config.vesting_duration_ms`,
        `recovery_time = end_time + 86_400_000`.
      - `WinnerSlashedCollateral` → full `winner.address` if
        `round_slashed_collateral > 0` (cross-asset), inline datum
        `PayoutTag(circle_id, round, WinnerSlashedCollateral)`.
    - Checks continuation at `outputs[out_ix]` resets `round_pot_collected = 0`,
      `round_slashed_collateral = 0`, all `paid_current_round = False`, preserves
      `config` / `circle_id` / `collateral_remaining` / `defaults_count` / address
      / exact vault solvency value, and sets status to `Completed` if
      `round + 1 == config.target_members`, else
      `Active { round: round + 1, round_deadline_ms: now_upper + config.round_duration_ms }`.
  - For `SettleAllExits`:
    - Status is `Completed`, `WindingDown`, or `Cancelled`.
    - For each member `i` with non-zero claimable balance, claims a distinct
      output to full `member.address` carrying their claimable collateral and
      (if `WindingDown && paid_current_round`) `quota` in `pot_asset`, with
      inline datum `PayoutTag(circle_id, i, ExitRefund)`.
    - Claims a distinct output to full `config.creator` address carrying
      `config.creator_deposit` lovelace with inline datum
      `PayoutTag(circle_id, 0, CreatorDepositReturn)`.
    - Verifies the transaction burns `-1` `(circle_policy, circle_id)` (and
      forbids settling two `SettleAllExits` inputs that share a `circle_id`,
      which is already impossible because each `circle_id` is unique). Note: if
      multiple distinct circles run `SettleAllExits` in one tx, each one's
      `circle_id` has minted amount `-1` under `circle_policy`.

## Invariants

1. **Global value conservation (solvency).** On every non-terminal circle UTxO,
   locked balances equal `creator_deposit` (in ADA) plus `round_pot_collected`
   (in `pot_asset`) plus `round_slashed_collateral + sum(m.collateral_remaining)`
   (in `collateral_asset`), combined when assets coincide, with no stray tokens.
2. **Thread NFT uniqueness.** Each `circle_id` derives from
   `blake2b_256(cbor.serialise(seed_utxo))` where `seed_utxo` is spent on mint.
3. **Config and order immutability.** `circle_id`, `config` (including
   snapshotted `fee_bps`), and the `members` payout sequence (once `Active`)
   never mutate.
4. **No trapped funds / no dead states.** Every state has a reachable path to
   burning the thread NFT and releasing 100% of remaining deposits — even if
   recruitment fails (`CancelCircle`), a participant defaults (`SlashDefault`),
   a participant exhausts partial collateral (`LiquidateInsolvent`), or a batch
   exit is inconvenient (`ClaimExit` individual pull fallback).
5. **No double satisfaction.** Every payout carries a unique `PayoutTag` inline
   datum binding `(circle_id, index, kind)`, and `settlement.withdraw` forbids
   matching the same output index twice within a transaction.
6. **No stake-reward redirection.** Payout outputs check the full `Address`
   (both payment and stake credential), not only the payment key hash.
7. **Permanent protocol settings and withdraw-0 registration.** `settings`
   rejects `Close`/`Burn`, and `settlement.publish` rejects deregistration.
8. **Rounding safety.** Protocol fees and vested portions floor via integer
   division, with remainders going deterministically to `winner_net` and
   `instant` respectively; zero dust remains locked in the vault.

## Known trust assumptions & out of scope

- **Partial-bond social credit risk (Mode A):** When `collateral_bond < (N - 1) * slash_per_quota`,
  repeated defaults by an early recipient beyond their posted bond trigger
  `LiquidateInsolvent`, protecting subsequent-round deposits from being frozen
  or paid to the defaulter, though earlier already-disbursed rounds cannot be
  clawed back on-chain. Use Mode B (`collateral_bond = (N - 1) * slash_per_quota`)
  for trustless circles among strangers.
- **Cross-asset valuation:** In cross-asset mode, `slash_per_quota` is a fixed
  collateral quantity chosen immutably at creation time; RotaVault does not use
  price oracles.
- **Deterministic payout ordering:** Turn order follows join order in v1 to
  avoid grindable on-chain randomness. Discount-bidding (*lance*) and
  commit-reveal ordering are left for v2.
- **One `CircleVault` UTxO per circle:** Bounded cohort sizes (`N <= 12`) keep
  datum size strictly bounded and well below Cardano's 16 KB transaction limit.
- **Exact `settings` governance deployment:** On `preprod`, a single key or
  multisig/DAO credential may hold `propose_auth` / `apply_auth` via
  ContractsLibrary's pluggable `Credential` abstraction.

- `settlement` (`withdraw-0` + `publish`) and `circle` (`mint` + `spend`) are
  published as **CIP-33 reference scripts** (alongside `linear_vesting`) during
  deployment so multi-output settlement transactions (`DisburseRound` and
  `SettleAllExits`) stay well beneath Cardano's 16,384-byte transaction limit
  instead of attaching both compiled scripts inline.
- `settings` (`mint` + `spend`) updates happen rarely and attach inline.

## Implementation

- Validators and unit/adversarial/property tests: `on-chain/` (Aiken v1.1.24, Plutus V3).
- Off-chain bindings, CLI, and Yaci DevKit E2E tests: `off-chain/` (MeshJS 2.0.1, TypeScript).
- Local throwaway devnet runner: `devnet/` (Yaci DevKit).
- Preprod web interface: `frontend/` (single command `just frontend`, `.env.example`).
- Compiled blueprint: `blueprint/plutus.json` (CIP-57).
