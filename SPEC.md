# time-meter/2: metered-time payments over Stellar payment channels

Status: **version 2**. Scope: Testnet.

This is a time layer (clock, pause, cut off, refund) over MPP `channel` and a modified copy of the
[one-way-channel](https://github.com/stellar-experimental/one-way-channel) contract.
Version 2 does not read version 1 sessions: close the open ones before upgrading.

`time-meter` was the first name of Maria Protocol. The identifier stays on the wire and in the
`@maria-protocol/*` packages.

## 0. What is forked and what is new

| Part | Origin |
|---|---|
| One way channel contract: deposit, signed cumulative commitments, `close` with refund of the remainder, `close_start` and `refund` | forked from `stellar-experimental/one-way-channel` |
| Authorized operator (`operator_close`, `operator_settle`) and platform fee capped at 0 to 1000 bps | added by us to the contract |
| Real time metering clock, pause and stop controls, one signed heartbeat per interval, automatic close that returns the unused deposit, abandonment and restart handling | added by us off chain (this document) |
| MPP `channel` challenge and credential verification | `@stellar/mpp`, unchanged |

The contract changes are described in [contracts/](contracts/README.md). They are **not audited**.

## 1. Parties

- **Payer**: a browser with a smart wallet (passkey) or a Varial account. It is the channel `from`.
- **Payee**: the channel `to`. Provides the service.
- **Server**: keeps the official clock, verifies, stores and settles.
- **Operator**: server account fixed when the channel opens; closes with `operator_close`. It cannot
  charge more than what was signed or send money to another account; it could close for less.
  In **own mode** the operator is the payee. In **platform mode** each session has its own payee and
  the server does not hold that key.
- **Sponsor**: account that pays network fees. Defaults to the operator.

### Fee

`feeBps` (0 to 1000) and `feeRecipient` are fixed at open and covered by the payer's authorization.
The fee is `floor(cumulative × feeBps / 10000)` and comes out of what the payee receives; the refund
to the payer does not pay it. If it cannot be delivered, it goes to the payee.

## 2. Money and rounding

Every amount is an integer in token base units (USDC: 7 decimals), sent as a decimal string.
Floating point is never used.

| Symbol | Meaning |
|---|---|
| `R` | hourly rate in base units (`"20.00"` → `200000000`) |
| `G` | `granularitySec` |
| `D` | `maxDurationSec`, a multiple of `G`; `N = D / G` |

- **Cumulative** after `k` full intervals: `price(k) = floor(R × k × G / 3600)`.
- The cumulative is rounded, never each increment: there is no drift and `price(N)` is the deposit.
- **Deposit** = `price(N)` = rate × maximum duration.
- `price(1) ≥ 1` is required.
- **Only full intervals** of running time are charged. The interval in progress is not.
  Running time accumulates across pauses.

Example (`R` = 20 USDC, `G` = 60): `price(1..3)` = `3333333`, `6666666`, `10000000`.

## 3. States

| State | Meaning |
|---|---|
| `created` | the session exists, without a channel |
| `funded` | channel verified on chain, with the deposit |
| `running` | the clock advances |
| `paused` | clock stopped; `pauseReason`: `payer`, `payee`, `missed_heartbeat`, `server_restart` |
| `closing` | accepts no commitments; a close is in progress |
| `settled` | closed; the payee received more than 0 and the rest returned to the payer |
| `refunded` | closed; the whole deposit returned to the payer |
| `expired` | never funded |

```
created → funded → running ⇄ paused
created → expired
funded | running | paused → closing → settled | refunded
```

`settled`, `refunded` and `expired` are final.

## 4. Messages

HTTP with JSON. `url` = `https://<host>/time/s/<sessionId>`, where `sessionId` is 128 random bits.
Every body carries `"v": "time-meter/2"`; an unknown version is rejected.

### 4.1 Read: `GET url`

```json
{
  "v": "time-meter/2",
  "sessionId": "q3J9…",
  "network": "stellar:testnet",
  "payee": "G…",
  "operator": "G…",
  "feeBps": 0,
  "feeRecipient": "G…",
  "token": "C…",
  "channelWasmHash": "a3189d09…a482",
  "ratePerHour": "200000000",
  "granularitySec": 60,
  "maxDurationSec": 3600,
  "deposit": "200000000",
  "graceSec": 10,
  "abandonSec": 300,
  "refundWaitingPeriod": 720,
  "state": "running",
  "pauseReason": null,
  "channel": "C…",
  "runningMs": 125000,
  "signedIntervals": 2,
  "signedAmount": "6666666",
  "settlementTx": null,
  "settledAmount": null,
  "createdAt": 1800000000000,
  "endedAt": null
}
```

### 4.2 Open the channel: `POST url/channel`

The browser builds the deployment (the server does not decide what the passkey signs), computes the
channel address and sends:

```json
{
  "v": "time-meter/2",
  "funder": "C…",
  "commitmentKey": "<ed25519 public key, 64 hex>",
  "func": "<HostFunction XDR, base64>",
  "auth": ["<SorobanAuthorizationEntry XDR, base64>"],
  "zeroSignature": "<signature of the 0 commitment, 128 hex>"
}
```

Before sponsoring it, the server requires `func` to be exactly the deployment of `channelWasmHash`
with the session data. Then it verifies **on chain**: WASM hash, `token`, `from`, `to`,
`commitment_key`, operator, fee and its recipient, refund period, `balance ≥ deposit`,
`withdrawn = 0` and that no close has started. Only then does the session become `funded`.

`zeroSignature` allows closing and returning everything even if nothing is charged. It travels
outside MPP because MPP rejects 0 amounts; the contract accepts them (tested on Testnet).

### 4.3 Control: `POST url/control`

```json
{ "v": "time-meter/2", "action": "start", "seq": 1, "signature": "<128 hex>" }
```

`action`: `start` | `pause` | `resume` | `stop`. The session key signs the UTF-8 text:

```
time-meter/2\n<sessionId>\n<action>\n<seq>
```

`seq` is a strictly increasing integer. A repeated or lower `seq` is rejected.
`stop` on a session already `closing` or final returns the same result without sending another
transaction. The payee pauses or closes from the server SDK, not through this route.
The response is the object in 4.1.

### 4.4 Heartbeat: `POST url/heartbeat`

The standard MPP `channel` flow, unchanged:

1. Without credential → `402` with the challenge in `WWW-Authenticate: Payment …`;
   `amount = price(k) − price(k−1)`, plus `channel` and `methodDetails.cumulativeAmount`.
2. With `Authorization: Payment …` (`action: "voucher"`, `amount` = cumulative, `signature`)
   → `200` with the receipt and the object in 4.1.

If no heartbeat is due: `409` `{ "v", "error": "not_due", "dueInMs" }`.

The signed commitment is the XDR bytes of the `ScVal::Map`
`{ amount: i128, channel: Address, domain: "chancmmt", network: BytesN<32> }`, with an ed25519
signature.

### 4.5 Errors

`{ "v", "error": "<code>", "message" }` with codes `bad_version`, `bad_signature`, `bad_seq`,
`bad_state`, `bad_channel`, `bad_amount` (the heartbeat does not sign exactly `price(k)`),
`bad_request`, `not_found`, `not_due`.

## 5. Heartbeats and clock

- The official clock is the server's (monotonic). Interval `k` ends at `runningMs = k × G`.
- At the end of each interval the client signs `price(k)`.
- The client keeps its own clock and **refuses to sign** more than
  `price(floor((its running time + 2 s) / G))`.
- If the signature for `k` does not arrive within `graceSec`, the server moves to `paused`
  (`missed_heartbeat`), freezes the clock at `k × G` and tells the payee (`onStateChange`), who cuts
  the service. To resume, that signature must arrive first.
- At `k = N` the deposit is used up: the clock stops and the server closes.
- The server advances sessions 5 at a time, so a slow network call for one does not hold the others.
  Transactions from one account are still submitted one at a time.

A pause is lifted only by whoever set it: the payee resumes its own (`payee`) from the SDK, the payer
resumes the rest. When the payee resumes, the client restarts its clock.

## 6. Risk for each party

| Party | Most it can lose |
|---|---|
| Payer | what it signed; the contract pays no more. It does not sign beyond its own clock |
| Payee | one interval plus `graceSec` of unsigned service |

Assumptions that break the payee's limit:

- If the payer starts `close_start` and the server is down for the **whole** refund period, the payer
  can recover the full deposit, including what was signed.
- If the payee loses its storage, it loses the signatures and therefore the charge.

The session key lives in `sessionStorage`. If stolen, it can only authorize payments to the payee,
up to the deposit.

## 7. Closing

| Case | What happens |
|---|---|
| Normal | the client signs any missing full intervals and sends `stop`; the server closes with the latest commitment (or the 0 one) |
| Closed tab | the heartbeat is missing → `paused`; after `abandonSec` the server closes. Applies to `missed_heartbeat` and `server_restart`; a manual pause or a funded session never started does not close on its own (the payee closes it, or the payer with `close_start`) |
| Deposit used up | the server closes for `price(N)`; without the last signature, for `price(N−1)` |
| Payee never closes | the payer calls `close_start` with its passkey or Varial, waits `refundWaitingPeriod` ledgers and calls `refund`. It needs neither the session key nor the server, but it does need an account that pays the fee (on Testnet, a temporary Friendbot one; the public relayer does not accept these calls) |
| `close_start` with the server up | the server detects it and closes right away with what was signed |
| Close submission fails | stays `closing` and retries; `close` can be repeated without paying twice |

## 8. Persistence and restart

Storage is a replaceable interface with atomic update. It keeps the session, the `seq`, the highest
cumulative amount with its signature, and the 0 signature.
On restart, `running` sessions become `paused` (`server_restart`) with the clock at the last signed
interval; `closing` ones retry the close.

## 9. Required tests

0 minutes · deposit used up · repeated or lower signature · double `stop` · closed tab ·
server restart · payee never closes.

## 10. Out of scope

Profiles, search, scheduling, ratings, video, mainnet, top ups (`top_up`) and partial settlements
(`settle` / `operator_settle`: the contract has them, the meter does not use them).
