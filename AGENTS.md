# AGENTS.md

Maria Protocol: pay by the minute in USDC on Stellar Testnet, built for 1:1 live sessions.
Live: https://maria-protocol.up.railway.app (test money only; the contract is not audited).

## How to run

Prerequisites: Node 22.23.4 or newer. Rust and Cargo are optional, only for the Soroban contract tests
(tested with Rust 1.101.0).

```bash
npm install --ignore-scripts
```

```bash
npm run site
```

`npm run site` builds everything and serves the local demo at http://localhost:4173. It needs internet
access to reach Stellar Testnet.

## Test and verify

| Command | What it checks |
|---|---|
| `npm test` | Node tests with a simulated chain |
| `npm run typecheck` | TypeScript |
| `cargo test -p channel` (run in `contracts/`) | Soroban contract |
| `npm run e2e` | SDK end to end on Testnet (needs internet) |

## Environment variables

None are needed on localhost: without `DATABASE_URL` the server uses an embedded database in
`data/pglite`, and without `MASTER_KEY` it creates a local key file in `data/`. Both are git ignored.

| Variable | When |
|---|---|
| `PUBLIC_URL` | public `https` address |
| `DATABASE_URL` | Postgres; required outside localhost |
| `MASTER_KEY` | 32 bytes in base64, encrypts server keys; required outside localhost |
| `DATABASE_CA_CERT` | optional CA certificate (PEM text or file path) to verify Postgres |
| `FEE_BPS`, `FEE_RECIPIENT` | platform fee in basis points and the address that receives it |
| `ADMIN_ADDRESSES` | comma separated addresses that see the admin view |
| `HOST`, `PORT`, `TRUST_PROXY` | `0.0.0.0` and `1` behind a hosting proxy |

## Repository map

| Path | What it is |
|---|---|
| `apps/platform` | hosted platform: site, app, dashboard, API and server |
| `packages/protocol` | amounts, rounding and messages |
| `packages/server` | Node SDK: sessions, verification, storage and settlement |
| `packages/client` | browser SDK: opens the channel, runs the clock and signs |
| `packages/react` | `<TimeMeter />` |
| `packages/mcp` | MCP server over the REST API |
| `contracts` | Soroban payment channel, a fork of `one-way-channel` with an operator and a fee |
| `examples` | mentoring, equipment rental and an agent script |

The `@maria-protocol/*` package scope is the internal name of these packages.

## MCP usage

Setup and tools are in [`packages/mcp`](packages/mcp/README.md), in
[/llms.txt](https://maria-protocol.up.railway.app/llms.txt) and in
[/docs/agents/](https://maria-protocol.up.railway.app/docs/agents/). Tools create, read, list, pause
and settle meters. A person authorizes every spending cap in the browser.
