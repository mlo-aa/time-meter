// /llms.txt (índice corto) y /llms-full.txt (referencia completa), para agentes que programan.
import { CHANNEL_WASM_HASH, PASSPHRASE, RPC_URL, USDC, USDC_CONTRACT } from "@maria-protocol/protocol";
import { AGENT_COMMAND, ENDPOINTS, LIVE, MCP_CONFIG, MCP_TOOLS } from "./agents.ts";
import { REPO } from "./layout.tsx";

const list = (rows: string[][]) => rows.map(([name, what]) => `- \`${name}\`: ${what}`).join("\n");

const CURL = `curl ${LIVE}/api/v1/sessions \\
  -H "authorization: Bearer $MARIA_API_KEY" \\
  -d '{"name":"Room 2","rate":"20.00","minutes":60,"granularitySec":60}'`;

const QUICKSTART = `1. Sign in at ${LIVE}/dashboard/ (passkey or Varial), create a project and an API key.
2. From your server:

\`\`\`bash
${CURL}
\`\`\`

3. Send the returned \`url\` to the payer. That page handles the passkey or Varial, the deposit and the clock.
4. Read the session, or receive signed webhooks, until \`state\` is \`settled\` or \`refunded\`.`;

const REACT = `\`\`\`jsx
import { createClient, smartAccountWallet, testnetSubmit } from "@maria-protocol/client";
import { TimeMeter } from "@maria-protocol/react";

const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });
<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} onEnd={(s) => console.log(s.state)} />
\`\`\`
The packages are not on npm: \`npm run pack\` in the repository builds them. \`url\` is the URL of a
self-hosted meter session (\`createMeter\` from \`@maria-protocol/server\`), not a hosted platform page.`;

const MCP = `Stdio server in \`packages/mcp\`. Build once with \`npm install --ignore-scripts && npm run build\`.

\`\`\`json
${MCP_CONFIG}
\`\`\`

Environment: \`MARIA_API_KEY\` (required), \`MARIA_API_URL\` (default ${LIVE}).

${list(MCP_TOOLS)}`;

const NETWORK = `- Network: Stellar Testnet only. Passphrase \`${PASSPHRASE}\`, RPC ${RPC_URL}
- USDC issuer \`${USDC.issuer}\`, asset contract \`${USDC_CONTRACT}\`
- Channel WASM SHA-256 \`${CHANNEL_WASM_HASH}\` (one channel contract per session)
- The contract is a fork of stellar-experimental/one-way-channel with an operator and a fee. **Not audited.**`;

export const llms = () => `# Maria Protocol

> Metered-time payments in USDC on Stellar Testnet. The payer sets aside a maximum, the clock charges
> full intervals, and what is not used goes back. Test money only; the contract is not audited.
> Main use: 1:1 live sessions (mentoring, tutoring, expert consultations).

## Who authorizes the money

AI agents and apps create, monitor, pause and settle meters through the REST API or MCP. A person authorizes the spending cap once, in the browser, with a passkey or Varial, and starts the meter. An agent cannot pay unattended.

## Quickstart

${QUICKSTART}

## REST API (${LIVE}/api/v1, header \`Authorization: Bearer tm_test_...\`)

${list(ENDPOINTS)}

## React SDK

\`<TimeMeter />\` from \`@maria-protocol/react\`: ${LIVE}/docs/react/

## MCP server

${MCP}

## Stellar Testnet contract

${NETWORK}

## Links

- Full reference: ${LIVE}/llms-full.txt
- For agents: ${LIVE}/docs/agents/
- API: ${LIVE}/docs/api/
- Webhooks: ${LIVE}/docs/webhooks/
- Source: ${REPO}
`;

export const llmsFull = (agentSource: string) => `${llms()}
---

# Full reference

## Create a session: request body

| Field | Type | Rule |
|---|---|---|
| name | string | 1 to 60 characters |
| rate | string | USDC per hour, greater than 0, up to 2 decimals |
| minutes | integer | 1 to 480; the maximum duration |
| granularitySec | integer | 10 or 60 |

The payee is the project's address; the request cannot change it.

## Session object

\`\`\`json
{ "id": "22 characters", "name": "Room 2", "url": "${LIVE}/s/…", "state": "running",
  "pauseReason": null, "payee": "G… or C…", "ratePerHour": "200000000", "deposit": "200000000",
  "feeBps": 250, "maxDurationSec": 3600, "granularitySec": 60, "runningMs": 125000,
  "total": "6666666", "fee": "166666", "net": "6500000", "returned": null, "tx": null,
  "createdAt": 1800000000000, "endedAt": null }
\`\`\`

Amounts are integer strings in base units (7 decimals). \`GET /api/v1/sessions\` answers \`{ "data": [...] }\`.
States: created, funded, running, paused, closing, settled, refunded, expired.
Only the side that paused can resume. An unopened link lasts 7 days.

## Errors and limits

Errors are \`{ "error", "message" }\`: llave_invalida (401), dato_invalido (400), json_invalido (400),
no_existe (404), bad_state (409), wallet_sin_usdc (409), demasiados_pedidos (429). 120 requests per
minute per project. Creating is not idempotent: list sessions before retrying.

## Webhooks

Set an https URL in the project. Events: session.created, session.funded, session.running,
session.paused, session.closing, session.settled, session.refunded, session.expired.
Body: \`{ "id", "type", "createdAt", "data": { "projectId", "session" } }\`.
Header \`Time-Meter-Signature: t=<seconds>,v1=<hex>\` is HMAC-SHA256 of \`\${t}.\${rawBody}\` with the
project's secret. Answer 2xx within 10 s; retries after 10 s, 1 min, 5 min, 30 min, 2 h and 12 h.
Events can repeat and arrive out of order.

## Who can do what

- The API key acts for the payee: create, read, pause, resume, close. It cannot spend a payer's money.
- The payer uses a passkey smart wallet or Varial (a G… account) and signs once to open the channel.
  A temporary key in the browser then signs the running total once per interval, with no pop-ups.
- The operator (the platform's key) can close with any amount the payer signed, never more, and cannot
  send money elsewhere.

## React SDK

${REACT}

## Agent example

Run: \`${AGENT_COMMAND}\`

\`\`\`ts
${agentSource.trim()}
\`\`\`

## Known limits

- Single server process: the clock and locks live in it.
- The contract does not extend its own TTL; a channel abandoned for long may need to be restored.
- The temporary signing key lives in sessionStorage; after closing the tab the payer recovers the
  deposit with their passkey.
- Mainnet is blocked: ${LIVE}/docs/mainnet/
`;
