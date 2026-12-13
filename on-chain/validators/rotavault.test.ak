//// Unit, adversarial (must-reject), and fuzz property tests for RotaVault validators.

use aiken/fuzz
use aiken/interval.{Finite, Interval, IntervalBound, NegativeInfinity, PositiveInfinity}
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{
  Assets, ada_asset_name, ada_policy_id, from_asset, from_lovelace, merge, zero,
}
use cardano/certificate.{RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Redeemer, ScriptPurpose,
  Spend, Transaction, placeholder,
}
use circle
use contracts_library/settings/types as settings_types
use contracts_library/vesting/types as vesting_types
use linear_vesting
use rotavault/types.{
  Active, AssetClass, BurnCircles, CancelCircle, Cancelled, CircleConfig,
  CircleDatum, CircleRedeemer, ClaimExit, Completed, Contribute, CreateCircle,
  CreatorDepositReturn, DisburseRound, ExitRefund, Join, Leave, LeaveRefund,
  LiquidateInsolvent, MemberState, ProtocolFee, ProtocolSettings, Recruiting,
  SettleAllExits, SlashDefault, WindingDown, WinnerInstant,
  WinnerSlashedCollateral, bps_denominator, vesting_recovery_grace_ms,
}
use rotavault/utils.{
  compute_payout_split, derive_circle_id, expected_vault_value, payout_tag_data,
}
use settings
use settlement

// -----------------------------------------------------------------------------
// Fixtures
// -----------------------------------------------------------------------------

const settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

const settings_token = "ROTAVAULT_SETTINGS"

const circle_policy =
  #"22222222222222222222222222222222222222222222222222222222"

const vesting_hash =
  #"33333333333333333333333333333333333333333333333333333333"

const settlement_hash =
  #"44444444444444444444444444444444444444444444444444444444"

const tusdm_policy =
  #"55555555555555555555555555555555555555555555555555555555"

const tusdm_name = "tUSDM"

const admin_pkh = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const treasury_pkh = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const creator_pkh = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const alice_pkh = #"01010101010101010101010101010101010101010101010101010101"

const alice_stake = #"10101010101010101010101010101010101010101010101010101010"

const bob_pkh = #"02020202020202020202020202020202020202020202020202020202"

const carol_pkh = #"03030303030303030303030303030303030303030303030303030303"

const attacker_stake = #"99999999999999999999999999999999999999999999999999999999"

const ada_asset = AssetClass {
  policy_id: ada_policy_id,
  asset_name: ada_asset_name,
}

const tusdm_asset = AssetClass { policy_id: tusdm_policy, asset_name: tusdm_name }

fn vk_addr(pkh: ByteArray) -> Address {
  Address { payment_credential: VerificationKey(pkh), stake_credential: None }
}

fn base_addr(pkh: ByteArray, stake_pkh: ByteArray) -> Address {
  Address {
    payment_credential: VerificationKey(pkh),
    stake_credential: Some(Inline(VerificationKey(stake_pkh))),
  }
}

fn circle_addr() -> Address {
  Address {
    payment_credential: Script(circle_policy),
    stake_credential: None,
  }
}

fn settings_addr() -> Address {
  Address {
    payment_credential: Script(settings_policy),
    stake_credential: None,
  }
}

fn ref_at(ix: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
    output_index: ix,
  }
}

fn mk_range(lower: Option<Int>, upper: Option<Int>) -> Interval {
  let lb =
    when lower is {
      Some(l) -> IntervalBound { bound_type: Finite(l), is_inclusive: True }
      None -> IntervalBound { bound_type: NegativeInfinity, is_inclusive: True }
    }
  let ub =
    when upper is {
      Some(u) -> IntervalBound { bound_type: Finite(u), is_inclusive: True }
      None -> IntervalBound { bound_type: PositiveInfinity, is_inclusive: True }
    }
  Interval { lower_bound: lb, upper_bound: ub }
}

fn default_ps() -> ProtocolSettings {
  ProtocolSettings {
    treasury: vk_addr(treasury_pkh),
    fee_bps: 200,
    min_members: 2,
    max_members: 12,
    min_quota: 2_000_000,
    min_output_ada: 2_000_000,
    vesting_script_hash: vesting_hash,
    settlement_script_hash: settlement_hash,
  }
}

fn settings_ref_input(ps: ProtocolSettings) -> Input {
  let raw_ps: Data = ps
  let sd: Data =
    settings_types.SettingsDatum { current: raw_ps, next: None, next_apply: None }
  Input {
    output_reference: ref_at(99),
    output: Output {
      address: settings_addr(),
      value: from_lovelace(2_000_000)
        |> merge(from_asset(settings_policy, settings_token, 1)),
      datum: InlineDatum(sd),
      reference_script: None,
    },
  }
}

fn default_config(vesting_bps: Int) -> CircleConfig {
  CircleConfig {
    creator: vk_addr(creator_pkh),
    creator_deposit: 5_000_000,
    target_members: 3,
    pot_asset: ada_asset,
    collateral_asset: ada_asset,
    quota: 50_000_000,
    collateral_bond: 100_000_000,
    slash_per_quota: 50_000_000,
    round_duration_ms: 600_000,
    join_deadline_ms: 1_000_000,
    fee_bps: 200,
    vesting_bps,
    vesting_duration_ms: if vesting_bps > 0 {
      3_600_000
    } else {
      0
    },
  }
}

fn circle_output(datum: CircleDatum) -> Output {
  let d: Data = datum
  Output {
    address: circle_addr(),
    value: expected_vault_value(circle_policy, datum),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

fn circle_input(ix: Int, datum: CircleDatum) -> Input {
  Input { output_reference: ref_at(ix), output: circle_output(datum) }
}

fn pubkey_input(ix: Int, pkh: ByteArray) -> Input {
  Input {
    output_reference: ref_at(ix),
    output: Output {
      address: vk_addr(pkh),
      value: from_lovelace(200_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn tag_output(addr: Address, value: Assets, tag: Data) -> Output {
  Output {
    address: addr,
    value,
    datum: InlineDatum(tag),
    reference_script: None,
  }
}

fn three_members(paid: Bool, collateral: Int) -> List<MemberState> {
  [
    MemberState {
      address: base_addr(alice_pkh, alice_stake),
      collateral_remaining: collateral,
      paid_current_round: paid,
      defaults_count: 0,
    },
    MemberState {
      address: vk_addr(bob_pkh),
      collateral_remaining: collateral,
      paid_current_round: paid,
      defaults_count: 0,
    },
    MemberState {
      address: vk_addr(carol_pkh),
      collateral_remaining: collateral,
      paid_current_round: paid,
      defaults_count: 0,
    },
  ]
}

fn spend_rdmr(ix: Int, rdmr: CircleRedeemer) -> Pair<ScriptPurpose, Redeemer> {
  let d: Data = rdmr
  Pair(Spend(ref_at(ix)), d)
}

// -----------------------------------------------------------------------------
// 1. Settings & withdraw-0 publish registration tests
// -----------------------------------------------------------------------------

test settings_mint_succeeds() {
  let seed = ref_at(0)
  let auth = VerificationKey(admin_pkh)
  let raw_ps: Data = default_ps()
  let sd: Data =
    settings_types.SettingsDatum { current: raw_ps, next: None, next_apply: None }
  let out =
    Output {
      address: settings_addr(),
      value: from_lovelace(2_000_000)
        |> merge(from_asset(settings_policy, settings_token, 1)),
      datum: InlineDatum(sd),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [pubkey_input(0, admin_pkh)],
      outputs: [out],
      mint: from_asset(settings_policy, settings_token, 1),
      extra_signatories: [admin_pkh],
    }
  settings.settings.mint(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    settings_types.Mint { out_ix: 0 },
    settings_policy,
    tx,
  )
}

test settings_rejects_fee_above_cap() {
  let seed = ref_at(0)
  let auth = VerificationKey(admin_pkh)
  let bad_ps = ProtocolSettings { ..default_ps(), fee_bps: 1_500 }
  let raw_ps: Data = bad_ps
  let sd: Data =
    settings_types.SettingsDatum { current: raw_ps, next: None, next_apply: None }
  let out =
    Output {
      address: settings_addr(),
      value: from_lovelace(2_000_000)
        |> merge(from_asset(settings_policy, settings_token, 1)),
      datum: InlineDatum(sd),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [pubkey_input(0, admin_pkh)],
      outputs: [out],
      mint: from_asset(settings_policy, settings_token, 1),
      extra_signatories: [admin_pkh],
    }
  !settings.settings.mint(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    settings_types.Mint { out_ix: 0 },
    settings_policy,
    tx,
  )
}

test settings_close_permanently_disabled() {
  let seed = ref_at(0)
  let auth = VerificationKey(admin_pkh)
  let raw_ps: Data = default_ps()
  let sd =
    settings_types.SettingsDatum { current: raw_ps, next: None, next_apply: None }
  !settings.settings.spend(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    Some(sd),
    settings_types.Close,
    ref_at(99),
    placeholder,
  ) && !settings.settings.mint(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    settings_types.Burn,
    settings_policy,
    placeholder,
  )
}

test settings_propose_and_apply_delayed() {
  let seed = ref_at(0)
  let auth = VerificationKey(admin_pkh)
  let cur_ps = default_ps()
  let new_ps = ProtocolSettings { ..cur_ps, fee_bps: 150 }
  let cur_data: Data = cur_ps
  let new_data: Data = new_ps
  let sd_cur =
    settings_types.SettingsDatum { current: cur_data, next: None, next_apply: None }
  let sd_prop =
    settings_types.SettingsDatum {
      current: cur_data,
      next: Some(new_data),
      next_apply: Some(160_000),
    }
  let sd_prop_data: Data = sd_prop
  let sd_applied_data: Data =
    settings_types.SettingsDatum { current: new_data, next: None, next_apply: None }
  let val =
    from_lovelace(2_000_000)
      |> merge(from_asset(settings_policy, settings_token, 1))

  let propose_tx =
    Transaction {
      ..placeholder,
      inputs: [settings_ref_input(cur_ps)],
      outputs: [
        Output {
          address: settings_addr(),
          value: val,
          datum: InlineDatum(sd_prop_data),
          reference_script: None,
        },
      ],
      validity_range: mk_range(Some(90_000), Some(100_000)),
      extra_signatories: [admin_pkh],
    }
  let apply_tx =
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: ref_at(99),
          output: Output {
            address: settings_addr(),
            value: val,
            datum: InlineDatum(sd_prop_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: settings_addr(),
          value: val,
          datum: InlineDatum(sd_applied_data),
          reference_script: None,
        },
      ],
      validity_range: mk_range(Some(160_000), Some(170_000)),
      extra_signatories: [admin_pkh],
    }
  settings.settings.spend(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    Some(sd_cur),
    settings_types.Propose { out_ix: 0 },
    ref_at(99),
    propose_tx,
  ) && settings.settings.spend(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    Some(sd_prop),
    settings_types.Apply { out_ix: 0 },
    ref_at(99),
    apply_tx,
  )
}

test settlement_accepts_register_and_rejects_unregister() {
  let cred = Script(settlement_hash)
  let reg = RegisterCredential { credential: cred, deposit: Never }
  let unreg = UnregisterCredential { credential: cred, refund: Never }
  settlement.settlement.publish(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    reg,
    placeholder,
  ) && !settlement.settlement.publish(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    unreg,
    placeholder,
  )
}

// -----------------------------------------------------------------------------
// 2. Circle lifecycle happy paths
// -----------------------------------------------------------------------------

test create_circle_succeeds() {
  let seed = ref_at(0)
  let cid = derive_circle_id(seed)
  let datum =
    CircleDatum {
      circle_id: cid,
      config: default_config(3_000),
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [pubkey_input(0, creator_pkh)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [circle_output(datum)],
      mint: from_asset(circle_policy, cid, 1),
      validity_range: mk_range(Some(100_000), Some(200_000)),
    }
  circle.circle.mint(
    settings_policy,
    settings_token,
    CreateCircle { seed_utxo: seed, out_ix: 0 },
    circle_policy,
    tx,
  )
}

test join_last_member_activates_circle() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let existing =
    [
      MemberState {
        address: base_addr(alice_pkh, alice_stake),
        collateral_remaining: cfg.collateral_bond,
        paid_current_round: False,
        defaults_count: 0,
      },
      MemberState {
        address: vk_addr(bob_pkh),
        collateral_remaining: cfg.collateral_bond,
        paid_current_round: False,
        defaults_count: 0,
      },
    ]
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: existing,
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active { round: 0, round_deadline_ms: 500_000 + cfg.round_duration_ms },
      members: three_members(False, cfg.collateral_bond),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      extra_signatories: [carol_pkh],
      validity_range: mk_range(Some(450_000), Some(500_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Join { member: vk_addr(carol_pkh), out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test leave_recruiting_returns_bond() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum = CircleDatum { ..in_datum, members: [] }
  let refund =
    tag_output(
      base_addr(alice_pkh, alice_stake),
      from_lovelace(cfg.collateral_bond),
      payout_tag_data(cid, 0, LeaveRefund),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum), refund],
      extra_signatories: [alice_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Leave { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test cancel_empty_circle_burns_nft_and_returns_deposit() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let dep_out =
    tag_output(
      vk_addr(creator_pkh),
      from_lovelace(cfg.creator_deposit),
      payout_tag_data(cid, 0, CreatorDepositReturn),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [dep_out],
      mint: from_asset(circle_policy, cid, -1),
      extra_signatories: [creator_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    CancelCircle { out_ix: 0 },
    ref_at(1),
    tx,
  ) && circle.circle.mint(
    settings_policy,
    settings_token,
    BurnCircles,
    circle_policy,
    tx,
  )
}

test contribute_and_slash_default_succeed() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_100_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let after_alice =
    CircleDatum {
      ..in_datum,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 100_000_000,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 100_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: 100_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 50_000_000,
    }
  let tx_contrib =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(after_alice)],
      extra_signatories: [alice_pkh],
    }
  let after_slash_bob =
    CircleDatum {
      ..after_alice,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 100_000_000,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 50_000_000,
          paid_current_round: True,
          defaults_count: 1,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: 100_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 100_000_000,
    }
  let tx_slash =
    Transaction {
      ..placeholder,
      inputs: [circle_input(2, after_alice)],
      outputs: [circle_output(after_slash_bob)],
      validity_range: mk_range(Some(1_100_001), Some(1_110_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Contribute { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx_contrib,
  ) && circle.circle.spend(
    settings_policy,
    settings_token,
    Some(after_alice),
    SlashDefault { member_index: 1, out_ix: 0 },
    ref_at(2),
    tx_slash,
  )
}

test disburse_round_with_vesting_and_claim() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(3_000)
  let now_upper = 1_200_000
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active {
        round: 1,
        round_deadline_ms: now_upper + cfg.round_duration_ms,
      },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  // 150 ADA * 2% = 3 ADA fee; net = 147 ADA; 30% vested = 44.1 ADA; instant = 102.9 ADA.
  let fee_out =
    tag_output(
      vk_addr(treasury_pkh),
      from_lovelace(3_000_000),
      payout_tag_data(cid, 0, ProtocolFee),
    )
  let instant_out =
    tag_output(
      base_addr(alice_pkh, alice_stake),
      from_lovelace(102_900_000),
      payout_tag_data(cid, 0, WinnerInstant),
    )
  let v_datum =
    vesting_types.VestingDatum {
      beneficiary: VerificationKey(alice_pkh),
      locker: VerificationKey(alice_pkh),
      vesting: [
        vesting_types.VestedAsset {
          policy: ada_policy_id,
          name: ada_asset_name,
          total: 44_100_000,
        },
      ],
      start_time: now_upper,
      end_time: now_upper + cfg.vesting_duration_ms,
      recovery_time: now_upper + cfg.vesting_duration_ms + vesting_recovery_grace_ms,
    }
  let v_data: Data = v_datum
  let vest_out =
    Output {
      address: Address {
        payment_credential: Script(vesting_hash),
        stake_credential: Some(Inline(VerificationKey(alice_stake))),
      },
      value: from_lovelace(44_100_000),
      datum: InlineDatum(v_data),
      reference_script: None,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [circle_output(out_datum), fee_out, instant_out, vest_out],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_150_000), Some(now_upper)),
    }
  let disburse_ok =
    circle.circle.spend(
      settings_policy,
      settings_token,
      Some(in_datum),
      rdmr,
      ref_at(1),
      tx,
    ) && settlement.settlement.withdraw(
      circle_policy,
      settings_policy,
      settings_token,
      Void,
      Script(settlement_hash),
      tx,
    )

  // Verify Alice can fully claim the produced VestingDatum via linear_vesting.
  let claim_tx =
    Transaction {
      ..placeholder,
      inputs: [Input { output_reference: ref_at(10), output: vest_out }],
      outputs: [
        Output {
          address: base_addr(alice_pkh, alice_stake),
          value: from_lovelace(44_100_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
      extra_signatories: [alice_pkh],
      validity_range: mk_range(
        Some(now_upper + cfg.vesting_duration_ms),
        Some(now_upper + cfg.vesting_duration_ms + 10_000),
      ),
    }
  disburse_ok && linear_vesting.linear_vesting.spend(
    settings_policy,
    Some(v_datum),
    vesting_types.Claim,
    ref_at(10),
    claim_tx,
  )
}

test settle_all_exits_completed_circle() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Completed,
      members: three_members(False, 100_000_000),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 0, ExitRefund),
        ),
        tag_output(
          vk_addr(bob_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 1, ExitRefund),
        ),
        tag_output(
          vk_addr(carol_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 2, ExitRefund),
        ),
        tag_output(
          vk_addr(creator_pkh),
          from_lovelace(cfg.creator_deposit),
          payout_tag_data(cid, 0, CreatorDepositReturn),
        ),
      ],
      mint: from_asset(circle_policy, cid, -1),
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, SettleAllExits)],
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  ) && circle.circle.mint(
    settings_policy,
    settings_token,
    BurnCircles,
    circle_policy,
    tx,
  )
}

test liquidate_insolvent_round_zero_routes_bonus_away_from_defaulter() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = CircleConfig { ..default_config(0), collateral_bond: 50_000_000 }
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_000_000 },
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 0,
          paid_current_round: False,
          defaults_count: 1,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 50_000_000,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: 50_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 50_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: WindingDown { failed_round: 0 },
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 0,
          paid_current_round: False,
          defaults_count: 2,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 50_000_000,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: 50_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
    }
  let liq_tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      validity_range: mk_range(Some(1_000_001), Some(1_010_000)),
    }
  // Bob pulls back BOTH his 50 ADA collateral and his 50 ADA round-0 quota via ClaimExit.
  let after_bob =
    CircleDatum {
      ..out_datum,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 0,
          paid_current_round: False,
          defaults_count: 2,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 0,
          paid_current_round: False,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: 50_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 0,
    }
  let bob_exit_tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(2, out_datum)],
      outputs: [
        circle_output(after_bob),
        tag_output(
          vk_addr(bob_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 1, ExitRefund),
        ),
      ],
      extra_signatories: [bob_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    LiquidateInsolvent { member_index: 0, out_ix: 0 },
    ref_at(1),
    liq_tx,
  ) && circle.circle.spend(
    settings_policy,
    settings_token,
    Some(out_datum),
    ClaimExit { member_index: 1, out_ix: 0 },
    ref_at(2),
    bob_exit_tx,
  )
}

test cross_asset_slash_and_disburse_succeeds() {
  let cid = derive_circle_id(ref_at(0))
  let cfg =
    CircleConfig {
      creator: vk_addr(creator_pkh),
      creator_deposit: 5_000_000,
      target_members: 2,
      pot_asset: tusdm_asset,
      collateral_asset: ada_asset,
      quota: 100_000_000,
      collateral_bond: 80_000_000,
      slash_per_quota: 80_000_000,
      round_duration_ms: 600_000,
      join_deadline_ms: 1_000_000,
      fee_bps: 200,
      vesting_bps: 0,
      vesting_duration_ms: 0,
    }
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 80_000_000,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 0,
          paid_current_round: True,
          defaults_count: 1,
        },
      ],
      round_pot_collected: 100_000_000,
      round_slashed_collateral: 80_000_000,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active { round: 1, round_deadline_ms: 2_200_000 },
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: 80_000_000,
          paid_current_round: False,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 0,
          paid_current_round: False,
          defaults_count: 1,
        },
      ],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        circle_output(out_datum),
        tag_output(
          vk_addr(treasury_pkh),
          from_lovelace(2_000_000) |> merge(from_asset(tusdm_policy, tusdm_name, 2_000_000)),
          payout_tag_data(cid, 0, ProtocolFee),
        ),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(2_000_000) |> merge(from_asset(tusdm_policy, tusdm_name, 98_000_000)),
          payout_tag_data(cid, 0, WinnerInstant),
        ),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(80_000_000),
          payout_tag_data(cid, 0, WinnerSlashedCollateral),
        ),
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_550_000), Some(1_600_000)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

// -----------------------------------------------------------------------------
// 3. Adversarial (must-reject) security tests
// -----------------------------------------------------------------------------

test attack_reject_config_mutation_on_contribute() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tampered =
    CircleDatum {
      ..in_datum,
      config: CircleConfig { ..cfg, fee_bps: 0 },
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: cfg.quota,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(tampered)],
      extra_signatories: [alice_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Contribute { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_duplicate_member_join() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let alice =
    MemberState {
      address: base_addr(alice_pkh, alice_stake),
      collateral_remaining: cfg.collateral_bond,
      paid_current_round: False,
      defaults_count: 0,
    }
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [alice],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum = CircleDatum { ..in_datum, members: [alice, alice] }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      extra_signatories: [alice_pkh],
      validity_range: mk_range(Some(100_000), Some(200_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Join { member: vk_addr(alice_pkh), out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_join_after_deadline() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [],
      extra_signatories: [alice_pkh],
      validity_range: mk_range(Some(900_000), Some(1_000_001)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Join { member: vk_addr(alice_pkh), out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_premature_slash() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [],
      validity_range: mk_range(Some(1_500_000), Some(1_600_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    SlashDefault { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_unbounded_slash_range() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [],
      validity_range: mk_range(None, Some(2_000_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    SlashDefault { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_disburse_without_withdraw_zero() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      withdrawals: [],
    }
  !circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    DisburseRound { out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_double_satisfaction_fee_and_winner() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  // Even when treasury equals Alice's address, reusing one 150 ADA output fails.
  let same_treasury_ps =
    ProtocolSettings { ..default_ps(), treasury: base_addr(alice_pkh, alice_stake) }
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active { round: 1, round_deadline_ms: 1_800_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(same_treasury_ps)],
      outputs: [
        circle_output(out_datum),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(150_000_000),
          payout_tag_data(cid, 0, WinnerInstant),
        ),
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_150_000), Some(1_200_000)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_cross_circle_fee_reuse() fail {
  let cid1 = derive_circle_id(ref_at(0))
  let cid2 = derive_circle_id(ref_at(1))
  let cfg = default_config(0)
  let in1 =
    CircleDatum {
      circle_id: cid1,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let in2 = CircleDatum { ..in1, circle_id: cid2 }
  let out1 =
    CircleDatum {
      ..in1,
      status: Active { round: 1, round_deadline_ms: 1_800_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  let out2 = CircleDatum { ..out1, circle_id: cid2 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(10, in1), circle_input(11, in2)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        circle_output(out1),
        circle_output(out2),
        // Only circle 1's fee output is included; circle 2 cannot reuse it.
        tag_output(
          vk_addr(treasury_pkh),
          from_lovelace(3_000_000),
          payout_tag_data(cid1, 0, ProtocolFee),
        ),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(147_000_000),
          payout_tag_data(cid1, 0, WinnerInstant),
        ),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(147_000_000),
          payout_tag_data(cid2, 0, WinnerInstant),
        ),
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [
        spend_rdmr(10, DisburseRound { out_ix: 0 }),
        spend_rdmr(11, DisburseRound { out_ix: 1 }),
      ],
      validity_range: mk_range(Some(1_150_000), Some(1_200_000)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_stake_credential_redirection() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active { round: 1, round_deadline_ms: 1_800_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        circle_output(out_datum),
        tag_output(
          vk_addr(treasury_pkh),
          from_lovelace(3_000_000),
          payout_tag_data(cid, 0, ProtocolFee),
        ),
        // Payment key is Alice, but stake credential is swapped to attacker.
        tag_output(
          base_addr(alice_pkh, attacker_stake),
          from_lovelace(147_000_000),
          payout_tag_data(cid, 0, WinnerInstant),
        ),
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_150_000), Some(1_200_000)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_tampered_vesting_locker() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(3_000)
  let now_upper = 1_200_000
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active {
        round: 1,
        round_deadline_ms: now_upper + cfg.round_duration_ms,
      },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  let bad_vest: Data =
    vesting_types.VestingDatum {
      beneficiary: VerificationKey(alice_pkh),
      // Attacker sets themselves as locker to cancel Alice's unclaimed prize later.
      locker: VerificationKey(creator_pkh),
      vesting: [
        vesting_types.VestedAsset {
          policy: ada_policy_id,
          name: ada_asset_name,
          total: 44_100_000,
        },
      ],
      start_time: now_upper,
      end_time: now_upper + cfg.vesting_duration_ms,
      recovery_time: now_upper + cfg.vesting_duration_ms + vesting_recovery_grace_ms,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        circle_output(out_datum),
        tag_output(
          vk_addr(treasury_pkh),
          from_lovelace(3_000_000),
          payout_tag_data(cid, 0, ProtocolFee),
        ),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(102_900_000),
          payout_tag_data(cid, 0, WinnerInstant),
        ),
        Output {
          address: Address {
            payment_credential: Script(vesting_hash),
            stake_credential: Some(Inline(VerificationKey(alice_stake))),
          },
          value: from_lovelace(44_100_000),
          datum: InlineDatum(bad_vest),
          reference_script: None,
        },
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_150_000), Some(now_upper)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_double_claim_exit() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Cancelled,
      members: [
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: 0,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      extra_signatories: [bob_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    ClaimExit { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_sub_min_utxo_fee_circle() {
  let seed = ref_at(0)
  let cid = derive_circle_id(seed)
  // 2 * 10 ADA = 20 ADA; 2% fee = 0.4 ADA (< 2 ADA min_output_ada) must reject.
  let bad_cfg =
    CircleConfig {
      ..default_config(0),
      target_members: 2,
      quota: 10_000_000,
      collateral_bond: 10_000_000,
      slash_per_quota: 10_000_000,
    }
  let datum =
    CircleDatum {
      circle_id: cid,
      config: bad_cfg,
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [pubkey_input(0, creator_pkh)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [circle_output(datum)],
      mint: from_asset(circle_policy, cid, 1),
      validity_range: mk_range(Some(100_000), Some(200_000)),
    }
  !circle.circle.mint(
    settings_policy,
    settings_token,
    CreateCircle { seed_utxo: seed, out_ix: 0 },
    circle_policy,
    tx,
  )
}

test attack_reject_multi_mint_thread_nft() fail {
  let seed = ref_at(0)
  let cid = derive_circle_id(seed)
  let datum =
    CircleDatum {
      circle_id: cid,
      config: default_config(0),
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [pubkey_input(0, creator_pkh)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [circle_output(datum)],
      mint: from_asset(circle_policy, cid, 2),
      validity_range: mk_range(Some(100_000), Some(200_000)),
    }
  circle.circle.mint(
    settings_policy,
    settings_token,
    CreateCircle { seed_utxo: seed, out_ix: 0 },
    circle_policy,
    tx,
  )
}

test attack_reject_empty_withdraw_zero() {
  let tx =
    Transaction {
      ..placeholder,
      reference_inputs: [settings_ref_input(default_ps())],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      mint: zero,
    }
  !settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_leave_without_refund_output() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum = CircleDatum { ..in_datum, members: [] }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      extra_signatories: [alice_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Leave { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_final_claim_exit_without_creator_deposit() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Cancelled,
      members: [
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [
        tag_output(
          vk_addr(bob_pkh),
          from_lovelace(cfg.collateral_bond),
          payout_tag_data(cid, 0, ExitRefund),
        ),
      ],
      mint: from_asset(circle_policy, cid, -1),
      extra_signatories: [bob_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    ClaimExit { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_unauthorized_join_without_signature() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      // Bob signs instead of Alice.
      extra_signatories: [bob_pkh],
      validity_range: mk_range(Some(100_000), Some(200_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Join { member: base_addr(alice_pkh, alice_stake), out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_unauthorized_leave_by_other_member() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let alice =
    MemberState {
      address: base_addr(alice_pkh, alice_stake),
      collateral_remaining: cfg.collateral_bond,
      paid_current_round: False,
      defaults_count: 0,
    }
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [alice],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum = CircleDatum { ..in_datum, members: [] }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [
        circle_output(out_datum),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(cfg.collateral_bond),
          payout_tag_data(cid, 0, LeaveRefund),
        ),
      ],
      // Bob attempts to force Alice out.
      extra_signatories: [bob_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Leave { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_premature_cancel_with_members() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum = CircleDatum { ..in_datum, status: Cancelled }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      extra_signatories: [creator_pkh],
      // Lower bound is still before join_deadline_ms (1_000_000).
      validity_range: mk_range(Some(500_000), Some(600_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    CancelCircle { out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_cancel_empty_by_non_creator() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Recruiting,
      members: [],
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [
        tag_output(
          vk_addr(creator_pkh),
          from_lovelace(cfg.creator_deposit),
          payout_tag_data(cid, 0, CreatorDepositReturn),
        ),
      ],
      mint: from_asset(circle_policy, cid, -1),
      // Non-creator tries to cancel before deadline.
      extra_signatories: [bob_pkh],
      validity_range: mk_range(Some(200_000), Some(300_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    CancelCircle { out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_double_contribute_same_round() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum { ..in_datum, round_pot_collected: 200_000_000 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(out_datum)],
      extra_signatories: [alice_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Contribute { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_underpaid_contribute_value() {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: cfg.quota,
    }
  // Continuing vault omits Alice's 50 ADA quota while marking her paid.
  let underfunded_out =
    Output {
      address: circle_addr(),
      value: expected_vault_value(circle_policy, in_datum),
      datum: InlineDatum(out_datum),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [underfunded_out],
      extra_signatories: [alice_pkh],
    }
  !circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Contribute { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_slash_already_paid_member() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(in_datum)],
      validity_range: mk_range(Some(1_600_000), Some(1_700_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    SlashDefault { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_liquidate_solvent_member() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [circle_output(CircleDatum { ..in_datum, status: WindingDown { failed_round: 0 } })],
      validity_range: mk_range(Some(1_600_000), Some(1_700_000)),
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    LiquidateInsolvent { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_disburse_before_all_members_covered() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: [
        MemberState {
          address: base_addr(alice_pkh, alice_stake),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(bob_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: True,
          defaults_count: 0,
        },
        MemberState {
          address: vk_addr(carol_pkh),
          collateral_remaining: cfg.collateral_bond,
          paid_current_round: False,
          defaults_count: 0,
        },
      ],
      round_pot_collected: 100_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active { round: 1, round_deadline_ms: 1_800_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        circle_output(out_datum),
        tag_output(
          vk_addr(treasury_pkh),
          from_lovelace(2_000_000),
          payout_tag_data(cid, 0, ProtocolFee),
        ),
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(98_000_000),
          payout_tag_data(cid, 0, WinnerInstant),
        ),
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_150_000), Some(1_200_000)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_disburse_wrong_round_winner() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(True, cfg.collateral_bond),
      round_pot_collected: 150_000_000,
      round_slashed_collateral: 0,
    }
  let out_datum =
    CircleDatum {
      ..in_datum,
      status: Active { round: 1, round_deadline_ms: 1_800_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
    }
  let rdmr = DisburseRound { out_ix: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        circle_output(out_datum),
        tag_output(
          vk_addr(treasury_pkh),
          from_lovelace(3_000_000),
          payout_tag_data(cid, 0, ProtocolFee),
        ),
        // Sends Round 0 pot to Bob instead of Alice.
        tag_output(
          vk_addr(bob_pkh),
          from_lovelace(147_000_000),
          payout_tag_data(cid, 0, WinnerInstant),
        ),
      ],
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, rdmr)],
      validity_range: mk_range(Some(1_150_000), Some(1_200_000)),
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_settle_all_exits_missing_creator_deposit() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Completed,
      members: three_members(False, 100_000_000),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 0, ExitRefund),
        ),
        tag_output(
          vk_addr(bob_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 1, ExitRefund),
        ),
        tag_output(
          vk_addr(carol_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 2, ExitRefund),
        ),
        // CreatorDepositReturn output omitted.
      ],
      mint: from_asset(circle_policy, cid, -1),
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, SettleAllExits)],
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_settle_all_exits_without_burning_nft() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Completed,
      members: three_members(False, 100_000_000),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      reference_inputs: [settings_ref_input(default_ps())],
      outputs: [
        tag_output(
          base_addr(alice_pkh, alice_stake),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 0, ExitRefund),
        ),
        tag_output(
          vk_addr(bob_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 1, ExitRefund),
        ),
        tag_output(
          vk_addr(carol_pkh),
          from_lovelace(100_000_000),
          payout_tag_data(cid, 2, ExitRefund),
        ),
        tag_output(
          vk_addr(creator_pkh),
          from_lovelace(cfg.creator_deposit),
          payout_tag_data(cid, 0, CreatorDepositReturn),
        ),
      ],
      // Thread NFT is not burned.
      mint: zero,
      withdrawals: [Pair(Script(settlement_hash), 0)],
      redeemers: [spend_rdmr(1, SettleAllExits)],
    }
  settlement.settlement.withdraw(
    circle_policy,
    settings_policy,
    settings_token,
    Void,
    Script(settlement_hash),
    tx,
  )
}

test attack_reject_burn_external_circle_nft() {
  let cid = derive_circle_id(ref_at(0))
  // Attacker attempts to burn a circle NFT sitting at a pubkey address (not Script(circle_policy)).
  let foreign_input =
    Input {
      output_reference: ref_at(1),
      output: Output {
        address: vk_addr(bob_pkh),
        value: from_lovelace(2_000_000) |> merge(from_asset(circle_policy, cid, 1)),
        datum: NoDatum,
        reference_script: None,
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [foreign_input],
      mint: from_asset(circle_policy, cid, -1),
    }
  !circle.circle.mint(
    settings_policy,
    settings_token,
    BurnCircles,
    circle_policy,
    tx,
  )
}

test attack_reject_spend_contribute_burning_nft() fail {
  let cid = derive_circle_id(ref_at(0))
  let cfg = default_config(0)
  let in_datum =
    CircleDatum {
      circle_id: cid,
      config: cfg,
      status: Active { round: 0, round_deadline_ms: 1_500_000 },
      members: three_members(False, cfg.collateral_bond),
      round_pot_collected: 0,
      round_slashed_collateral: 0,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [circle_input(1, in_datum)],
      outputs: [],
      mint: from_asset(circle_policy, cid, -1),
      extra_signatories: [alice_pkh],
    }
  circle.circle.spend(
    settings_policy,
    settings_token,
    Some(in_datum),
    Contribute { member_index: 0, out_ix: 0 },
    ref_at(1),
    tx,
  )
}

test attack_reject_settings_premature_apply() fail {
  let seed = ref_at(0)
  let auth = VerificationKey(admin_pkh)
  let cur_ps = default_ps()
  let new_ps = ProtocolSettings { ..cur_ps, fee_bps: 150 }
  let cur_data: Data = cur_ps
  let new_data: Data = new_ps
  let sd_prop =
    settings_types.SettingsDatum {
      current: cur_data,
      next: Some(new_data),
      next_apply: Some(160_000),
    }
  let sd_applied: Data =
    settings_types.SettingsDatum { current: new_data, next: None, next_apply: None }
  let val =
    from_lovelace(2_000_000)
      |> merge(from_asset(settings_policy, settings_token, 1))
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: ref_at(99),
          output: Output {
            address: settings_addr(),
            value: val,
            datum: InlineDatum(sd_prop),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: settings_addr(),
          value: val,
          datum: InlineDatum(sd_applied),
          reference_script: None,
        },
      ],
      // Attempts Apply before next_apply = 160_000.
      validity_range: mk_range(Some(120_000), Some(150_000)),
      extra_signatories: [admin_pkh],
    }
  settings.settings.spend(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    Some(sd_prop),
    settings_types.Apply { out_ix: 0 },
    ref_at(99),
    tx,
  )
}

test attack_reject_settings_unauthorized_propose() {
  let seed = ref_at(0)
  let auth = VerificationKey(admin_pkh)
  let cur_ps = default_ps()
  let new_ps = ProtocolSettings { ..cur_ps, fee_bps: 900 }
  let cur_data: Data = cur_ps
  let new_data: Data = new_ps
  let sd_cur =
    settings_types.SettingsDatum { current: cur_data, next: None, next_apply: None }
  let sd_prop: Data =
    settings_types.SettingsDatum {
      current: cur_data,
      next: Some(new_data),
      next_apply: Some(160_000),
    }
  let val =
    from_lovelace(2_000_000)
      |> merge(from_asset(settings_policy, settings_token, 1))
  let tx =
    Transaction {
      ..placeholder,
      inputs: [settings_ref_input(cur_ps)],
      outputs: [
        Output {
          address: settings_addr(),
          value: val,
          datum: InlineDatum(sd_prop),
          reference_script: None,
        },
      ],
      validity_range: mk_range(Some(90_000), Some(100_000)),
      // Attacker signs instead of admin_pkh.
      extra_signatories: [bob_pkh],
    }
  !settings.settings.spend(
    seed,
    auth,
    auth,
    60_000,
    settings_token,
    Some(sd_cur),
    settings_types.Propose { out_ix: 0 },
    ref_at(99),
    tx,
  )
}

test attack_reject_linear_vesting_attacker_cancel() fail {
  let v_datum =
    vesting_types.VestingDatum {
      beneficiary: VerificationKey(alice_pkh),
      locker: VerificationKey(alice_pkh),
      vesting: [
        vesting_types.VestedAsset {
          policy: ada_policy_id,
          name: ada_asset_name,
          total: 44_100_000,
        },
      ],
      start_time: 1_200_000,
      end_time: 1_800_000,
      recovery_time: 1_800_000 + vesting_recovery_grace_ms,
    }
  let v_data: Data = v_datum
  let vest_out =
    Output {
      address: Address {
        payment_credential: Script(vesting_hash),
        stake_credential: Some(Inline(VerificationKey(alice_stake))),
      },
      value: from_lovelace(44_100_000),
      datum: InlineDatum(v_data),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [Input { output_reference: ref_at(10), output: vest_out }],
      outputs: [
        Output {
          address: vk_addr(creator_pkh),
          value: from_lovelace(44_100_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
      // Creator tries to cancel Alice's self-locked vesting even after recovery_time.
      extra_signatories: [creator_pkh],
      validity_range: mk_range(
        Some(1_800_000 + vesting_recovery_grace_ms + 10_000),
        Some(1_800_000 + vesting_recovery_grace_ms + 20_000),
      ),
    }
  linear_vesting.linear_vesting.spend(
    settings_policy,
    Some(v_datum),
    vesting_types.Cancel,
    ref_at(10),
    tx,
  )
}

// -----------------------------------------------------------------------------
// 4. Fuzz property test: payout split conserves value with zero dust loss
// -----------------------------------------------------------------------------

test prop_payout_split_conserves_value(
  params via fuzz.tuple3(
    fuzz.int_between(0, 100_000_000_000),
    fuzz.int_between(0, 1_000),
    fuzz.int_between(0, 8_000),
  ),
) {
  let (pot, fee_bps, vesting_bps) = params
  let (fee, instant, vested) =
    compute_payout_split(pot, fee_bps, vesting_bps, True, 2_000_000)
  let (fee_tok, instant_tok, vested_tok) =
    compute_payout_split(pot, fee_bps, vesting_bps, False, 2_000_000)
  and {
    fee >= 0,
    instant >= 0,
    vested >= 0,
    fee + instant + vested == pot,
    fee * bps_denominator <= pot * fee_bps,
    fee_tok >= 0,
    instant_tok >= 0,
    vested_tok >= 0,
    fee_tok + instant_tok + vested_tok == pot,
    fee_tok * bps_denominator <= pot * fee_bps,
  }
}
