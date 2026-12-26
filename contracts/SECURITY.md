# Security review and threat model: channel contract

**Security review of the Maria Protocol channel contract on Stellar Testnet.**

This document reviews [`channel/src/lib.rs`](channel/src/lib.rs): scope, invariants, tests and threat model.

## Scope: what differs from upstream

Base: [`stellar-experimental/one-way-channel`](https://github.com/stellar-experimental/one-way-channel),
commit `25dea1b`. Code differences, comments aside:

| Area | Change |
|---|---|
| Constructor | takes `operator`, `fee_bps` and `fee_recipient`; rejects `fee_bps` above 1000 (`FeeTooHigh`) |
| New entry points | `operator_settle`, `operator_close`: same effect as `settle` and `close`, authorized by the operator |
| New getters | `operator`, `fee_bps`, `fee_recipient` |
| Payment path | `settle` and `close` now share `do_settle`, `do_close` and `pay`; `pay` splits the fee |
| Fee math | `fee_of` is `floor(amount * fee_bps / 10000)` on the cumulative total; each payment sends the difference |
| Failed fee transfer | the fee goes to the payee, so the platform cannot block a close |
| Events and errors | `Fee` event, `FeeTooHigh` error |

`top_up`, `close_start`, `refund`, `prepare_commitment` and the commitment format are unchanged.

## Invariants

Run `cargo test -p channel` in `contracts/` (38 tests).

| Invariant | Tests |
|---|---|
| Nothing is paid without a commitment signed by the session key for this channel and network | `test_invalid_signature`, `operator_cannot_raise_the_amount` |
| Commitments are cumulative: an older one pays nothing more | `test_settle_incremental`, `test_settle_older_commitment_no_op`, `test_close_after_settle` |
| A payment above the channel balance reverts entirely | `test_close_amount_exceeds_balance`, `more_than_the_balance_reverts_entirely` |
| Only the recipient can use `settle` and `close`; only the operator can use the `operator_` variants | `nobody_else_can_close_or_settle` |
| The fee is capped at 1000 bps and computed on the cumulative total | `fee_is_capped`, `fee_above_cap_cannot_open`, `partial_settles_add_up_to_the_fee_on_the_total`, `fee_math_is_an_exact_floor_without_overflow` |
| `refund` needs `close_start` and the full waiting period, and charges no fee | `test_refund_before_close_start_fails`, `test_refund_too_early`, `test_refund_at_exact_effective_ledger`, `test_close_start_and_refund`, `refund_never_charges_a_fee` |

`operator`, `fee_bps` and `fee_recipient` are immutable by construction: they are written in the
constructor and no function changes them. The contract has no upgrade or admin function. The payer
authorizes the deployment, including those three values.

## Trust assumptions and known risks

**Operator**

- Under-settlement: the operator can close with any commitment the payer signed, including the one
  for 0. This hurts the payee, who gets less than earned.
- Liveness: if the operator never closes, the payee must call `settle` or `close` with a commitment
  they hold. In the hosted platform the server holds the commitments, so the payee depends on it.
- The operator cannot charge above the highest signed commitment or change where the money goes.

**Payer**

- Recovery is `close_start`, wait `refund_waiting_period` ledgers, then `refund`. Both calls need the
  payer's wallet: losing the passkey or the Stellar account means losing that path.
- `refund` returns the whole remaining balance, including amounts signed but not yet settled. The
  payee or operator must settle before the window ends.
- The waiting period is set at deployment; the contract accepts any value. The hosted platform and
  the server SDK default to 720 ledgers (about one hour). The client SDK refuses, before depositing,
  a server that proposes more than 17280 ledgers (about one day); `maxRefundWaitingPeriod` changes
  that limit. A client that calls the contract without the SDK has no such limit.

**Off chain**

- The contract knows nothing about time. The browser signs one commitment per completed interval
  with a session key, so the payer trusts the code served to their browser to sign only for time
  used. The most that key can authorize is the channel balance.
- The session key lives in `sessionStorage`; anything that can run code on the page can use it.
- The clock and locks live in a single server process.

**Platform**

- The token issuer keeps whatever powers the asset gives it (for example, freezing balances).
- The contract does not extend its own storage lifetime; a channel left idle long enough can be
  archived and would need to be restored before use.

## Reporting

Open an issue at https://github.com/mlo-aa/maria-protocol/issues. This is test money only.
