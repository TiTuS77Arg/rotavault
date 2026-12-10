# Protocol specification

This folder holds the **specification** of **RotaVault**: what the protocol
does and why it is safe, written as plain text (Markdown) for people to read.
Nothing in it is executed or built.

Use it to design a change before writing validators, and to review changes
against: if the code and the spec disagree, one of them is wrong.

## Conventions

- One document per protocol or feature.
- Each document describes **actors**, **assets**, **validators** (parameters,
  datum, redeemer, and the rules they enforce), **transactions** (inputs,
  outputs, reference inputs, withdrawals, mint), and the **invariants** the
  protocol must keep.
- Keep the spec in step with the code: any change to a validator updates its
  spec in the same commit.

## Documents

- [`rotavault.md`](rotavault.md): RotaVault non-custodial rotating savings
  circle (ROSCA) protocol specification, replacing the initial `giftcard`
  example.
