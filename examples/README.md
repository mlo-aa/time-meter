# Examples

Two integrations of the same SDK and the same `<TimeMeter />`. Testnet only.

| | [mentoria](mentoria/) (mentoring) | [equipo](equipo/) (equipment) |
|---|---|---|
| What is charged | time with a person | use of a projector |
| Rate | 20 USDC/h, per minute, 30 min max | 12 USDC/h, every 30 s, 10 min max |
| Payee side | only listens to `onStateChange` | also cuts off, resumes and takes it back (`pause`, `resume`, `close`) |
| Run | `npm run example:mentoria` → http://localhost:3001 | `npm run example:equipo` → http://localhost:3002 |

What is specific to each one is in its `server.ts` and `app.tsx`. `comun/` holds what is not part of
the SDK: the passkey wallet, the test USDC and the static server (which mounts `createRelayerProxy()`).

Each start creates a temporary payee and keeps state in memory: restarting the server loses previous
sessions, and the deposit is recovered with "Recover my deposit".

For the hosted REST API, [agent-meter](agent-meter/) is a single script: an agent or compute
provider that charges in 10-second intervals.
