# <img src="apps/platform/brand/maria-isotype-32.svg" alt="" width="28"> Maria Protocol

**English** · [Español](README.es.md)

> 🎬 **Demo video:** _link coming soon_
>
> **Judging?** Start with [JUDGES.md](JUDGES.md). **AI agents:** [docs](https://maria-protocol.up.railway.app/docs/agents/) ·
> [llms.txt](https://maria-protocol.up.railway.app/llms.txt) · [MCP server](packages/mcp/README.md)

**The metered-time payment protocol on Stellar.** Named after *la maría*, what Costa Ricans call a
taxi meter. Pay in USDC for the time that runs: AI agents, pay-per-minute APIs and GPU or compute
jobs, as well as human sessions and rentals such as tutoring, consulting, coworking or equipment. The
payer sets aside a maximum, the meter runs in intervals, and whatever is not used goes back.

> The product is **Maria**. Code identifiers keep the project's first name, Time Meter: the
> `@time-meter/*` packages, `<TimeMeter />`, the `Time-Meter-Signature` header and the repository.

**Try it now (Stellar Testnet, test money only):**

- **Platform:** https://maria-protocol.up.railway.app — charge, pay, receipts, dashboard and
  REST API. The live deployment runs `FEE_BPS=250` (2.5 % platform fee); the code default is 0.

> Hosted on Railway's free plan: the first load after a quiet period can take about 10 seconds.
> If you get a 502, reload.

> Testnet only. The payment channel contract is **not audited**. Do not use it with real money.

## What it does

Channel payments are not new: we build on `MPP channel` and the
[one-way-channel](https://github.com/stellar-experimental/one-way-channel) contract, to which we added
an operator and a fee ([contracts/](contracts/README.md), unaudited; the live platform uses it). What we
contribute is the **time layer between two people**:

- a clock with pause, resume and cut-off from the payee side;
- one signed heartbeat per interval: if it is missing, the session pauses;
- close and return of the unused amount, and deposit recovery if the payee stops responding;
- a drop-in component, `<TimeMeter />`.

**Maximum risk:** the payee can lose one unpaid interval (plus 10 s of grace); the payer never pays
more than they signed. Messages, states and rounding are in [SPEC.md](SPEC.md) (Spanish).

## Integrate it

Two ways, depending on who runs the server.

### A. Hosted REST API (5-minute quickstart)

No Stellar code and no keys on your side.

1. Open the [dashboard](https://maria-protocol.up.railway.app/dashboard/), sign in with a
   passkey or Freighter, create a project and an API key.
2. Create a session from your server:

```bash
curl https://maria-protocol.up.railway.app/api/v1/sessions \
  -H "authorization: Bearer $MARIA_API_KEY" \
  -d '{"name":"Room 2","rate":"20.00","minutes":60,"granularitySec":60}'
```

3. Send the returned `url` to the payer. That page handles the passkey or Freighter, the deposit and the clock.
4. Set a webhook URL in the project to get signed events (`session.funded`, `session.running`,
   `session.settled`, …). Verify the `Time-Meter-Signature` header over the raw body:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, header, rawBody) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((part) => part.split("=")));
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && v1?.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```

You can also `GET /api/v1/sessions`, and `POST /api/v1/sessions/:id/pause`, `/resume` or `/close`.
`rate` is in USDC per hour; `granularitySec` is 10 or 60; `minutes` goes from 1 to 480. Amounts in
responses are integers with 7 decimals. Full reference:
[API docs](https://maria-protocol.up.railway.app/docs/api/).

### B. Self-hosted SDK

Run the meter inside your own server, with your own payee key.

```js
// server
import { createMeter, createRelayerProxy, fileStore, toNodeHandler } from "@time-meter/server";

const meter = createMeter({ baseUrl, payee, store: fileStore("time-meter.json") });
await meter.start();
app.use("/time", toNodeHandler(meter.handle));
app.use("/relayer", toNodeHandler(createRelayerProxy())); // the public relayer rejects browsers (CORS)
const { url } = await meter.createSession({
  payee: payee.publicKey(), ratePerHour: "20.00", granularitySec: 60, maxDurationSec: 3600,
});
```

```jsx
// browser
const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });
<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} />
```

- **[Step-by-step integration guide](docs/integration.md)**, from an empty project.
- **[Two examples](examples/README.md)** with the same SDK: mentoring and projector rental.
- The packages are not on npm yet: `npm run pack` puts them in `release/`.

| Package | What it is |
|---|---|
| [`packages/protocol`](packages/protocol) | amounts, rounding and messages |
| [`packages/server`](packages/server) | Node SDK: sessions, verification, storage, settlement and relayer proxy |
| [`packages/client`](packages/client) | browser SDK: opens the channel, runs the clock and signs |
| [`packages/react`](packages/react) | `<TimeMeter />` |
| [`packages/mcp`](packages/mcp) | MCP server over the REST API, for AI agents |

## Related projects

| | Who it is for | Difference |
|---|---|---|
| [routedock](https://github.com/winsznx/routedock) (MIT) | agents paying for APIs, with x402 and MPP | charges for data usage; no clock, pause or interface for services between people |
| [usagepay](https://github.com/skopolabs/usagepay) (MIT) | machines (EV charging demo, in Wh) | charges signed meter readings; no clock, pause or drop-in component |

We did not copy code from either.

## What is real and what is simulated

| Real, on Testnet | Simulated |
|---|---|
| smart wallet, channel, deposit, signatures, settlement and refund | the value of the money: test USDC bought on the Testnet DEX with Friendbot XLM |
| passkey with fingerprint or face (tested by hand on a computer and a phone, on an earlier deployment) | automated tests use a software passkey |
| | in the examples, "start the call" and "turn on the projector" only change a state and write a log line |

Network fees are paid by temporary accounts funded by **Friendbot**, which **does not exist on
mainnet**. Production would need another fee payer: the public SDF relayer only accepts smart wallet
deployments.

## Sample transactions

| Case | Transaction |
|---|---|
| Create smart wallet | [`a55de4087fe74d442497131044668b463d07dcd2abfe5ee8efd5d3d46b35ad1d`](https://stellar.expert/explorer/testnet/tx/a55de4087fe74d442497131044668b463d07dcd2abfe5ee8efd5d3d46b35ad1d) |
| Deploy and fund channel | [`157c5be9019042a3855606162d1ea41598847977961fa4ab4c41cd40be732836`](https://stellar.expert/explorer/testnet/tx/157c5be9019042a3855606162d1ea41598847977961fa4ab4c41cd40be732836) |
| Close with 3 commitments | [`a85e7c969f2e139a8d0223e54f35e8a9363065e3e52b3d25a011e3b27da88269`](https://stellar.expert/explorer/testnet/tx/a85e7c969f2e139a8d0223e54f35e8a9363065e3e52b3d25a011e3b27da88269) |
| Hosted platform: charge with fee | [`e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38`](https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38) |
| Minimal page (`web/`): 2 heartbeats | [`de627a0e41f943a0d4dd8c0c8215cd66b83e8d1bcc2a6b2099e324f710bbce54`](https://stellar.expert/explorer/testnet/tx/de627a0e41f943a0d4dd8c0c8215cd66b83e8d1bcc2a6b2099e324f710bbce54) |
| Mentoring example | [`c3c6118969aa3d1875bc699f05efdd341271081f23a1e86a4b7a7a0bff54740d`](https://stellar.expert/explorer/testnet/tx/c3c6118969aa3d1875bc699f05efdd341271081f23a1e86a4b7a7a0bff54740d) |
| Equipment example | [`481dc85440b2a2e02165375f4a859a0f80da013a03cda5d449f37e2466021df6`](https://stellar.expert/explorer/testnet/tx/481dc85440b2a2e02165375f4a859a0f80da013a03cda5d449f37e2466021df6) |
| After restarting the hosted service | [`b62e2384741c743dca331a4046e7c37ea52a0a561acd10b3a822a4784ca3ad4d`](https://stellar.expert/explorer/testnet/tx/b62e2384741c743dca331a4046e7c37ea52a0a561acd10b3a822a4784ca3ad4d) |
| Normal close | [`24885aa7eff5bb5cf0ee3a01749d70d97a4a021bf4145640fed655827dd3d29e`](https://stellar.expert/explorer/testnet/tx/24885aa7eff5bb5cf0ee3a01749d70d97a4a021bf4145640fed655827dd3d29e) |
| Zero minutes | [`580301e1b19b41aefded2dc39e30a82376eb46711e13a767683e41dbadc4eb87`](https://stellar.expert/explorer/testnet/tx/580301e1b19b41aefded2dc39e30a82376eb46711e13a767683e41dbadc4eb87) |
| Tab closed and server restarted | [`caf66021e8ec629ad125fb3e74592f8fdb68d4d06d8efa9a8db4ce54d6a78d60`](https://stellar.expert/explorer/testnet/tx/caf66021e8ec629ad125fb3e74592f8fdb68d4d06d8efa9a8db4ce54d6a78d60) |
| Payee never closes: close_start | [`c5d65edc8f6eada88a75711d18a5e723ccf795027d82281046d18cc20a469e1a`](https://stellar.expert/explorer/testnet/tx/c5d65edc8f6eada88a75711d18a5e723ccf795027d82281046d18cc20a469e1a) |
| Payee never closes: refund | [`d12cf19f62af20253c85bbc086f975f09de555170a1facc8155cef9ef7f3c1e7`](https://stellar.expert/explorer/testnet/tx/d12cf19f62af20253c85bbc086f975f09de555170a1facc8155cef9ef7f3c1e7) |

## The app

`npm run site` serves the landing page, docs and:

- `/app`: the payee signs in with a passkey or Freighter, creates sessions, shares a link and QR
  code, pauses, cuts off and sees the history with CSV export.
- `/s/:id`: the payer sees rate, maximum and fee before accepting; live meter and deposit recovery.
- `/r/:id`: shareable receipt.
- `/dashboard`: projects, API keys (shown once, stored hashed), sessions, income and signed webhooks
  with retries.
- `/dashboard/admin`: volume and fees, only for `ADMIN_ADDRESSES`.
- `/health`: `200 {"ok":true}`, without touching the network or the database.

### Configuration

| Variable | When |
|---|---|
| `PUBLIC_URL` | public `https` address |
| `DATABASE_URL` | Postgres; required outside localhost |
| `MASTER_KEY` | 32 bytes in base64, encrypts server keys; required outside localhost |
| `DATABASE_CA_CERT` | optional: CA certificate (PEM text or file path). When set, the Postgres certificate is verified and any `ssl*` parameter in `DATABASE_URL` is ignored |
| `FEE_BPS`, `FEE_RECIPIENT` | platform fee in basis points (default 0; the live deployment uses 250) and the address that receives it |
| `ADMIN_ADDRESSES` | comma-separated addresses that see the admin view |
| `HOST`, `PORT`, `TRUST_PROXY` | `0.0.0.0` and `1` behind a hosting proxy |

**Signing in from another device** works if the passkey is synced (iCloud, Google) or used from the
phone via the browser's QR code. Without the passkey the account cannot be recovered, a running
session cannot be continued on another device, and passkeys are tied to the domain.

**Freighter** works on both sides. A payee needs a `G…` account with a USDC trustline; a payer's "Get
test USDC" creates the account and adds the trustline. A payer signs once to open the channel. Tested
on Testnet with a simulated extension that signs with a real key, not with the real extension.

## Development

Node 22.23.4 or newer.

```bash
npm install --ignore-scripts
```

| Command | What it does |
|---|---|
| `npm test` | local tests (simulated chain) |
| `npm run typecheck` | TypeScript |
| `npm run e2e` | end to end on Testnet |
| `npx tsx apps/platform/e2e-browser.ts` | the whole platform in a headless browser (after `npm run site:build`) |
| `npm run example:mentoria` / `example:equipo` | examples on ports 3001 and 3002 |
| `npm run site` | the platform on port 4173 |
| `npm start` | the minimal demo; `PUBLIC_URL` and `DATA_DIR` on a host |

Tests cover: 0 minutes, exhausted deposit, repeated or lower signature, double "stop", closed tab,
restarted server, payee that never closes and unconfirmed deposit.

## Known limits

- The server is **a single long-running process**: the clock and locks live in it. `fileStore` does
  not work with multiple instances.
- The session key lives in `sessionStorage`: closing the tab loses the session controls, but the
  deposit can still be recovered with the passkey.
- The default refund window is 720 ledgers, about one hour.
- Integration time has not been measured with an outside developer.
- [What is missing for mainnet](docs/mainnet.md) (Spanish): today it only runs on Testnet.

## Dependency security

`@stellar/stellar-sdk` 17.5.0 pins `axios` 1.20.0, which has `npm audit` alerts. This repository
raises it to 1.23.0 with `overrides`. That code is not included in the demo or example bundles. The
override is **not inherited**: whoever installs the packages will see the alert until the SDK updates
or they add the same block. `package.json` also pins `semver` 7.8.6 under `@stellar/freighter-api`
(marked deprecated on npm) for GHSA-rfgr-cjwv-66j6.

## Third-party code

| Component | License |
|---|---|
| `@stellar/stellar-sdk`, `smart-account-kit` | Apache-2.0 |
| `@stellar/mpp`, `mppx`, `viem`, `react`, `axios` | MIT |

`vendor/` holds `@stellar/mpp` built unchanged from its official repository
([details](vendor/README.md)).

## License

[MIT](LICENSE). The package in `vendor/` keeps [its own notice](vendor/LICENSE-stellar-mpp.txt).
