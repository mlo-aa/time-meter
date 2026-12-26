# Maria Protocol: judges guide

Stellar Hacks: Full Orbit. **Stellar Testnet only, test money only.** The payment contract is not audited.

- Live: https://maria-protocol.up.railway.app
- Guide on the site: https://maria-protocol.up.railway.app/docs/judges/
- For agents: https://maria-protocol.up.railway.app/docs/agents/ and https://maria-protocol.up.railway.app/llms.txt

## Evidence by criterion

| Criterion | What to look at | Live | Code | Tests |
|---|---|---|---|---|
| **Working product (30)** | Passkey sign-up, payer with passkey or Freighter, session link, deposit, live meter, settlement, recovery, receipt, history | [/app/](https://maria-protocol.up.railway.app/app/) · [fee transaction](https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38) | [`apps/platform/client`](apps/platform/client) · [`apps/platform/server`](apps/platform/server) | [`e2e-browser.ts`](apps/platform/e2e-browser.ts) (whole platform on Testnet) · [`sesiones.test.ts`](apps/platform/test/sesiones.test.ts) |
| **Innovation (25)** | A time layer on payment channels: clock, pause, heartbeat per interval, cut-off; operator and fee in the contract; agent tools | [/docs/architecture/](https://maria-protocol.up.railway.app/docs/architecture/) | [`SPEC.md`](SPEC.md) · [`packages/server`](packages/server) · [`contracts/`](contracts/README.md) · [`packages/mcp`](packages/mcp) | [`packages/server/test`](packages/server/test) · [`mcp.test.ts`](packages/mcp/test/mcp.test.ts) |
| **Market fit (25)** | Metered work: agents and compute, per-minute APIs, coaching, rentals. REST API, webhooks, React component and MCP for integrators | [/dashboard/](https://maria-protocol.up.railway.app/dashboard/) · [/docs/api/](https://maria-protocol.up.railway.app/docs/api/) | [`examples/agent-meter`](examples/agent-meter) · [`examples/`](examples) · [`packages/react`](packages/react) | [`integradores.test.ts`](apps/platform/test/integradores.test.ts) (keys, webhooks) |
| **Code quality (20)** | Typed end to end, small dependency set, documented limits | [/docs/mainnet/](https://maria-protocol.up.railway.app/docs/mainnet/) | [`packages/`](packages) · [`docs/mainnet.md`](docs/mainnet.md) | `npm run typecheck` · `npm test` |

On market fit: there are no production users or traction numbers to show, and integration time has not
been measured with an outside developer.

## 3-minute walkthrough

Creating a wallet and getting test money each take about 30 seconds.

1. **Sign up** at [/app/](https://maria-protocol.up.railway.app/app/) with your fingerprint or face.
2. **Wallet → Get test USDC.**
3. **New session:** rate 360, maximum 2 minutes, 10-second interval. Open the link in a private window,
   press *Pay with fingerprint or face*, *Get test USDC*, *Deposit*, *Start*.
4. **Close the tab.** Open the link again, choose *Continue with my passkey*, then *Recover my deposit*.
   The unused money comes back; what was already signed can still be paid to the payee.
5. **Receipt:** *View the receipt*: charged, fee, returned and transaction.
6. **Developers:** in [/dashboard/](https://maria-protocol.up.railway.app/dashboard/), create a project
   and a key, then use `curl`, the [MCP server](packages/mcp/README.md) or
   [the agent example](examples/agent-meter/README.md).

## On chain

**Live fee transaction:**
[`e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38`](https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38).
12.00 USDC deposited, 2.00 charged: 1.95 to the payee plus **0.05** platform fee (2.5 %); 10.00 unused
went back to the payer. The live deployment runs `FEE_BPS=250`; the code default is 0.

**Channel WASM SHA-256:** `a3189d09941a506dc59d282fac987645f3fc96b175521e2c8828f7a6a8faa482`.
Rebuild it with Rust 1.101.0:

```bash
cd contracts
```

```bash
cargo build --release --target wasm32v1-none -p channel
```

```bash
shasum -a 256 target/wasm32v1-none/release/channel.wasm
```

More contract transactions (operator close, fee limits, refund) are in
[contracts/README.md](contracts/README.md#on-testnet).

## Verified Testnet transactions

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

## Architecture decisions

Conscious choices for an MVP, with their cost.

**The contract does not extend its own TTL.** Sessions are short (the hosted API caps them at 8 hours)
and the server closes them, so we kept the fork small. Cost: a channel abandoned for long enough can be
archived and must be restored, with a fee, before closing or refunding it.

**An operator can close.** It lets the platform settle without holding the payee's key, and the payee
gets paid even when offline. Cost: the operator could close for less than was signed, which hurts the
payee. It can never charge more or send money elsewhere.

**One server process.** The clock and locks live in memory, which keeps the metering logic simple and
testable. Cost: no horizontal scaling, and a restart pauses running sessions.

**A session key signs the intervals.** Payers use a passkey or Freighter once to open the channel, then
a temporary key in the tab signs each interval without pop-ups. Cost: that key lives in
`sessionStorage`, so closing the tab means recovering the deposit; passkeys are tied to the domain.

**Testnet only.** Mainnet is blocked in code until there is an audit, key management and a fee payer.
See [docs/mainnet.md](docs/mainnet.md).
