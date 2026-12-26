# Time Meter channel contract

**Not audited. Testnet only.** Threat model and invariants: [SECURITY.md](SECURITY.md).

A modified copy of [stellar-experimental/one-way-channel](https://github.com/stellar-experimental/one-way-channel),
commit `25dea1b`, Apache-2.0 license ([LICENSE](LICENSE)). `Cargo.lock` starts from the original.

## Changes

- The constructor also takes `operator`, `fee_bps` (0 to 1000) and `fee_recipient`; they are fixed and
  covered by the payer's authorization.
- `operator_close` and `operator_settle`: the same as `close` and `settle`, authorized by the operator.
- The fee is `floor(cumulative × fee_bps / 10000)`; each close sends the difference. If it cannot be
  delivered, it goes to the payee. `refund` charges nothing.
- `Fee` event, `FeeTooHigh` error and getters for `operator`, `fee_bps`, `fee_recipient`.
- The commitment format does not change.

## What the operator can do

Close at any time with any signed commitment, including the one for 0: it can hurt the payee by
charging less. It cannot charge more than what was signed or send money to another account.

## Build and test

```bash
cargo test -p channel
cargo build --release --target wasm32v1-none -p channel
```

With Rust 1.101.0 the WASM has SHA-256 `a3189d09941a506dc59d282fac987645f3fc96b175521e2c8828f7a6a8faa482`.

## On Testnet

Uploaded on 24 Dec 2026 with that same hash. The SDKs and the app use it. To repeat the check:

```bash
npx tsx scripts/e2e-contrato.ts
```

| Tested with real channels | Transaction |
|---|---|
| WASM upload | `94e6d13dae908294f3e8bec0881ad73829d2b52d2e390602e6b4fac5b7eaf8f1` |
| partial `operator_settle`, 2.5 % fee | `15966dd6eadd647d8482db84ed1e43856cd471df236da894323a1878a1faa320` |
| `operator_close` with a rounding amount | `5bade6b0a4ce116f4ee31b75778b100529868084046ea04cd8bb9eacf0912dae` |
| `close` by a stranger, rejected | `b2a997d2e8ba3ed276904a7192f53c6a067330ad69b2f3ccda94b85805af4bf6` |
| `close` by the payee | `fbac98a1bcdf0bad5d8e6b34703a63cfc4b9c4dfbc731fa6a19f7a515a17b6df` |
| fee that cannot be delivered | `f581cf6e00c58a22441a1d20ddc0bea3098441965ca1bd0cb82a646e848cb513` |
| `refund` without fee | `b19b0d60675b87cf6ed97da14b93452ef77b5aa39441f51b685740272036171c` |

A fee of 1001 is rejected on open; the network answers `InvalidAction`, without the `FeeTooHigh` code.

The original WASM published on Testnet (`53d78c2e…`) could not be reproduced from its source: building
the original gave `489f98dd…`.

## Spanish doc comments left on purpose

The `///` comments of `operator_settle` and `operator_close` are part of the contract spec inside the
deployed WASM, so editing them (or moving lines in `lib.rs`) changes its hash. In English:

- `operator_settle`: same as `settle`, authorized by the operator. Money goes to the same destinations.
- `operator_close`: same as `close`, authorized by the operator. Money goes to the same destinations.
  The operator picks which signed commitment to use: it can charge less than was signed (hurting the
  recipient), never more and never to another account.
