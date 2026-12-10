//// Linear vesting spending validator powered directly by ContractsLibrary v0.2.0.
//// Holds optional vested payout tranches produced during `DisburseRound`.

use cardano/transaction.{OutputReference, Transaction, find_input}
use contracts_library/vesting/linear.{validate_cancel, validate_claim}
use contracts_library/vesting/types.{Cancel, Claim, VestingDatum, VestingRedeemer}

validator linear_vesting {
  spend(
    datum: Option<VestingDatum>,
    redeemer: VestingRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(vesting_datum) = datum
    when redeemer is {
      Claim -> {
        expect Some(own_input) = find_input(tx.inputs, own_ref)
        validate_claim(vesting_datum, own_input.output, tx)
      }
      Cancel -> validate_cancel(vesting_datum, tx)
    }
  }

  else(_) {
    fail
  }
}
