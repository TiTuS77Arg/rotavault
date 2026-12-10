//// Global RotaVault protocol settings multivalidator backed by ContractsLibrary v0.2.0.
////
//// Per ContractsLibrary's `settings` safety notice, `Close` and `Burn` are
//// permanently disabled so live circles reading the reference NFT can never
//// be locked out by destroying the singleton settings UTxO.

use cardano/address.{Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use contracts_library/settings/reference.{reference_mint, reference_spend}
use contracts_library/settings/types.{
  Apply, Burn, Close, Mint, MintRedeemer, Propose, SettingsDatum, SpendRedeemer,
}
use rotavault/utils.{validate_protocol_settings}

validator settings(
  seed_utxo: OutputReference,
  propose_auth: Credential,
  apply_auth: Credential,
  apply_delay: Int,
  settings_token_name: AssetName,
) {
  mint(redeemer: MintRedeemer, own_policy: PolicyId, tx: Transaction) {
    expect apply_delay >= 0
    when redeemer is {
      Mint { .. } ->
        reference_mint(
          seed_utxo,
          apply_auth,
          settings_token_name,
          redeemer,
          own_policy,
          tx,
          validate_protocol_settings,
        )
      Burn -> False
    }
  }

  spend(
    datum: Option<SettingsDatum>,
    redeemer: SpendRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect apply_delay >= 0
    when redeemer is {
      Propose { .. } | Apply { .. } ->
        reference_spend(
          propose_auth,
          apply_auth,
          apply_delay,
          datum,
          redeemer,
          own_ref,
          tx,
          validate_protocol_settings,
        )
      Close -> False
    }
  }

  else(_) {
    fail
  }
}
