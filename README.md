![maria protocol: pay by the minute in USDC on Stellar](docs/banner.png)

# Maria Protocol

**Live:** https://maria-protocol.up.railway.app · **Demo video:** https://youtu.be/rE6e1CELMEs · **English** · [Español](README.es.md)

[![CI](https://github.com/mlo-aa/maria-protocol/actions/workflows/ci.yml/badge.svg)](https://github.com/mlo-aa/maria-protocol/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-000000)](LICENSE)
![Network: Stellar Testnet](https://img.shields.io/badge/network-Stellar%20Testnet-d61f26)
![Node 22.23.4 or newer](https://img.shields.io/badge/node-%E2%89%A5%2022.23.4-ffc400)

[![Watch the demo video](https://img.youtube.com/vi/rE6e1CELMEs/maxresdefault.jpg)](https://youtu.be/rE6e1CELMEs)

**Pay by the minute for 1:1 live sessions: mentoring, tutoring and expert consultations.** The client
sets aside a maximum in USDC on Stellar, the meter runs while the call runs, and whatever is not used
goes back.

Booking platforms and tools embed the same meter through the REST API, the React SDK or the MCP server.

> **Why Maria?** In Costa Rica, a red taxi's meter is called *la maría*. It starts when the ride
> begins, charges only for the real trip and stops the moment you get out. Maria brings that meter to
> internet time.

> Testnet only, with test money. The payment channel contract is **not audited**.

## Try it in 3 minutes

You need a browser with passkeys. Everything is Testnet test money.

1. **Create a session.** [Sign up](https://maria-protocol.up.railway.app/app/) with your fingerprint or
   face, choose **New session**, set a name, an hourly rate and a maximum duration, pick the 10 second
   interval and press **Create link**.
2. **Fund it.** Open the link in a private window, press **Pay with fingerprint or face** (or **Pay with
   Varial**), then **Get test USDC** and **Deposit**.
3. **Run the meter.** Press **Start** and watch the total grow every 10 seconds. Keep the tab open.
4. **Settle and inspect.** Press **End & settle**. Follow the transaction link on the receipt to
   [Stellar Expert](https://stellar.expert/explorer/testnet) and see the payment, the fee and the
   refund.

## How it works

1. **Open and cap.** The payee sets an hourly rate and a maximum duration. The payer signs once, with a
   passkey or Varial, to put the maximum in a payment channel.
2. **Tick off chain.** For each full interval (10 s or 60 s), a temporary key in the payer's browser
   signs the running total. No pop-ups and no network fee per interval.
3. **Settle and refund.** One transaction pays the payee and the platform fee and returns the rest. If
   the payee stops responding, the payer can recover the deposit.

The payee can lose at most one unpaid interval (plus 10 s of grace). The payer never pays more than
they signed. Messages, states and rounding are in [SPEC.md](SPEC.md).

## What we forked and what we built

Maria's Soroban contract forks and extends
[`one-way-channel`](https://github.com/stellar-experimental/one-way-channel) (Apache-2.0), the payment
channel that the `@stellar/mpp` SDK works with.

| Layer | What it has |
|---|---|
| Inherited from `one-way-channel` | deposit, signed cumulative commitments, refund of the remainder on close, `close_start` and `refund` |
| Added by us to the contract | authorized operator (`operator_close`, `operator_settle`) and a platform fee capped at 0 to 1000 bps |
| Added by us off chain | real time metering clock, pause and stop controls, one signed heartbeat per interval, automatic close that returns the unused deposit, webhooks, API and apps |

The contract changes are **not audited**. Details in [contracts/README.md](contracts/README.md) and the
threat model in [contracts/SECURITY.md](contracts/SECURITY.md).

## Verified on Testnet

| What | Value |
|---|---|
| Channel contract WASM (SHA-256), one channel per session | `a3189d09941a506dc59d282fac987645f3fc96b175521e2c8828f7a6a8faa482` |
| A session's channel | [`CCLJ3QOHA7MOPI25NLENGNNWPZ4GBJCXLDWY2OOMOHH4PFVTTRTCZQ2D`](https://stellar.expert/explorer/testnet/contract/CCLJ3QOHA7MOPI25NLENGNNWPZ4GBJCXLDWY2OOMOHH4PFVTTRTCZQ2D) |
| Its settlement | [`e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38`](https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38) |

In that settlement 12.00 USDC had been set aside and 2.00 were charged: 1.95 to the payee, 0.05 of
platform fee (2.5 %) and 10.00 back to the payer. The live deployment runs `FEE_BPS=250`; the code
default is 0. How to build the contract and more transactions: [contracts/](contracts/README.md).

Two more live settlements:

| Payer signs with | Settlement |
|---|---|
| Varial browser extension | [`e57ab97b2daad88a3d51ef73c28be76d73bbf728d69856c7e7887a1e33109763`](https://stellar.expert/explorer/testnet/tx/e57ab97b2daad88a3d51ef73c28be76d73bbf728d69856c7e7887a1e33109763) |
| Passkey, split screen | [`51156b80d6d1f3b836bd6bb74f5125172d0923f1911562a0d28a84a2714fe58c`](https://stellar.expert/explorer/testnet/tx/51156b80d6d1f3b836bd6bb74f5125172d0923f1911562a0d28a84a2714fe58c) |

## Why Stellar over card pre-authorizations

| | Card pre-authorization | Maria Protocol on Stellar (Testnet today) |
|---|---|---|
| Unused money | the hold often takes 5 to 7 business days to release | returned by the settlement transaction itself, in about 5 seconds |
| Cost | typically 2.9% plus cross-border FX, with chargeback risk | 2.5% platform fee, the same USDC everywhere |
| Who holds the money | card issuer and processor (custodial) | a Soroban payment channel (non-custodial) |
| Metering | one amount captured at the end | a signed payment for every completed interval, live |

## Quickstart

### REST API

No Stellar code and no keys on your side. Sign in to the
[developer console](https://maria-protocol.up.railway.app/dashboard/), create a project and an API
key, then create a session from your server:

```bash
curl https://maria-protocol.up.railway.app/api/v1/sessions \
  -H "authorization: Bearer $MARIA_API_KEY" \
  -d '{"name":"Room 2","rate":"20.00","minutes":60,"granularitySec":60}'
```

Send the returned `url` to the payer. Read the session or receive signed webhooks until it is
`settled` or `refunded`. [API reference](https://maria-protocol.up.railway.app/docs/api/).

### React SDK

For running the meter inside your own server, with your own payee key:

```js
// server
import { createMeter, createRelayerProxy, fileStore, toNodeHandler } from "@maria-protocol/server";

const meter = createMeter({ baseUrl, payee, store: fileStore("time-meter.json") });
await meter.start();
app.use("/time", toNodeHandler(meter.handle));
app.use("/relayer", toNodeHandler(createRelayerProxy()));
const { url } = await meter.createSession({
  payee: payee.publicKey(), ratePerHour: "20.00", granularitySec: 60, maxDurationSec: 3600,
});
```

```jsx
// browser
const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });
<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} />
```

The first name of Maria Protocol was Time Meter, which some wire names still carry. The
packages are on npm: [`@maria-protocol`](https://www.npmjs.com/org/maria-protocol). [Integration guide](docs/integration.md) and
[examples](examples/README.md).

### MCP server, for AI agents

AI agents and apps create, monitor, pause and settle meters through the REST API or MCP.
A person authorizes the spending cap once, in the browser, with a passkey or Varial, and starts the meter. An agent cannot pay unattended.

```json
{ "mcpServers": { "maria": {
  "command": "npx",
  "args": ["-y", "@maria-protocol/mcp"],
  "env": { "MARIA_API_KEY": "tm_test_..." }
} } }
```

Details in [packages/mcp](packages/mcp/README.md). Agents can also read
[llms.txt](https://maria-protocol.up.railway.app/llms.txt) and the
[agent docs](https://maria-protocol.up.railway.app/docs/agents/).

## Repository

| Path | What it is |
|---|---|
| [`apps/platform`](apps/platform) | the hosted platform: site, app, dashboard, API and server |
| [`packages/protocol`](packages/protocol) | amounts, rounding and messages |
| [`packages/server`](packages/server) | Node SDK: sessions, verification, storage and settlement |
| [`packages/client`](packages/client) | browser SDK: opens the channel, runs the clock and signs |
| [`packages/react`](packages/react) | `<TimeMeter />` |
| [`packages/mcp`](packages/mcp) | MCP server over the REST API |
| [`contracts`](contracts) | the Soroban channel, a fork of [one-way-channel](https://github.com/stellar-experimental/one-way-channel) with an operator and a fee |
| [`examples`](examples) | mentoring, equipment rental and an agent script |

## Development

```bash
npm install --ignore-scripts
```

| Command | What it does |
|---|---|
| `npm test` | local tests (simulated chain) |
| `npm run typecheck` | TypeScript |
| `cargo test -p channel` (in `contracts/`) | contract tests |
| `npm run site` | the platform on port 4173 |
| `npm run e2e` | SDK end to end on Testnet |
| `npx tsx apps/platform/e2e-browser.ts` | the whole platform in a headless browser (after `npm run site:build`) |

### Configuration

| Variable | When |
|---|---|
| `PUBLIC_URL` | public `https` address |
| `DATABASE_URL` | Postgres; required outside localhost |
| `MASTER_KEY` | 32 bytes in base64, encrypts server keys; required outside localhost |
| `DATABASE_CA_CERT` | optional CA certificate (PEM text or file path) to verify Postgres |
| `FEE_BPS`, `FEE_RECIPIENT` | platform fee in basis points and the address that receives it |
| `ADMIN_ADDRESSES` | comma separated addresses that see the admin view |
| `HOST`, `PORT`, `TRUST_PROXY` | `0.0.0.0` and `1` behind a hosting proxy |

## Known limits

- The server is a single process: the clock and locks live in it. It advances 5 sessions at a time;
  transactions from one account are still submitted one by one.
- The session key lives in `sessionStorage`. Closing the tab loses the controls, but the deposit can
  still be recovered with the passkey or Varial.
- The operator cannot charge above the highest commitment the payer signed. If it never closes, the
  payer can recover the deposit with `close_start` and `refund` after the refund window, 720 ledgers
  (about one hour) by default ([contracts/SECURITY.md](contracts/SECURITY.md)).
- Passkeys are tied to the domain. Without the passkey, its account cannot be recovered.
- Not on mainnet yet. Working on it.

## Roadmap

1. Move the session clock and locks from single process memory to Postgres or Redis, to run several instances.
2. ~~Publish the SDK packages to npm.~~ Done: `@maria-protocol/*` 0.1.0.
3. External security audit of the forked `one-way-channel` contract before Mainnet.
4. Pilot integrations with 1:1 mentoring and tutoring platforms.

## Third-party code

`@stellar/stellar-sdk` and `smart-account-kit` (Apache-2.0); `@stellar/mpp`, `mppx`, `viem`, `react`
and `axios` (MIT). `vendor/` holds `@stellar/mpp` built unchanged from its official repository
([details](vendor/README.md)). `package.json` raises `axios` to 1.23.0 and pins `semver` 7.8.6 under
`@stellar/freighter-api` for open advisories; those overrides are not inherited by whoever installs the
packages.

## License

[MIT](LICENSE). The package in `vendor/` keeps [its own notice](vendor/LICENSE-stellar-mpp.txt).
