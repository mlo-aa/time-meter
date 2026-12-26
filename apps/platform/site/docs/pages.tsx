import type { ReactNode } from "react";
import { AGENT_COMMAND, ENDPOINTS, LLMS_URL, MCP_CONFIG, MCP_TOOLS } from "../agents.ts";
import { PROOF, REPO } from "../layout.tsx";

export const GROUPS = ["Start", "Build", "For agents", "Protocol"] as const;

export interface Doc {
  group: (typeof GROUPS)[number];
  slug: string;
  title: string;
  summary: string;
  body: ReactNode;
  script?: string;
}

const Code = ({ children }: { children: string }) => <pre><code>{children}</code></pre>;
const Table = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <div className="tabla">
    <table>
      <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{i === 0 ? <code>{c}</code> : c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);

const PAGES: Doc[] = [
  {
    group: "Start", slug: "", title: "Documentation",
    summary: "Charge by the minute in USDC on Stellar: quickstart, REST API, React component, agent tools and protocol.",
    body: <>
      <p>Maria charges by time in USDC on Stellar. The payer sets aside a maximum, the amount runs in intervals and what is not used goes back.</p>
      <h2>Start</h2>
      <p><a href="/docs/quickstart/">Quickstart</a>: a live session from sign-up to receipt in about 5 minutes.</p>
      <h2>Build</h2>
      <p><a href="/docs/api/">REST API</a>, the <a href="/docs/react/">React component</a>, <a href="/docs/webhooks/">webhooks</a> or the <a href="/docs/inicio/">self-hosted SDK</a>.</p>
      <h2>For agents</h2>
      <p><a href="/docs/agents/">llms.txt, the MCP server and a pay-per-minute example</a>.</p>
      <h2>Protocol</h2>
      <p><a href="/docs/architecture/">Architecture</a>, <a href="/docs/mainnet/">mainnet and security</a> and the <a href="/docs/judges/">judges guide</a>. Source: <a href={REPO}>GitHub</a>.</p>
      <p className="aviso">Stellar Testnet only. The payment contract is not audited: do not use it with real money.</p>
    </>,
  },
  {
    group: "Start", slug: "quickstart", title: "Quickstart", summary: "A live session on Testnet in about 5 minutes: charge, pay and get the receipt.",
    body: <>
      <p>You need a browser with passkeys. Everything uses Testnet test money.</p>
      <h2>1. Charge</h2>
      <p><a href="/app/">Sign up</a> with your fingerprint or face. Choose <b>New session</b>, set a name, an hourly rate and a maximum duration, pick the 10-second interval and press <b>Create link</b>.</p>
      <h2>2. Pay</h2>
      <p>Open the link in a private window. Press <b>Pay with fingerprint or face</b> (or <b>Pay with Freighter</b>), then <b>Get test USDC</b>, <b>Deposit</b> and <b>Start</b>.</p>
      <h2>3. Settle</h2>
      <p>Press <b>End &amp; settle</b>. The receipt shows what was charged, the fee, what went back and the transaction.</p>
      <h2>Or from your server</h2>
      <p>Create a project and a key in the <a href="/dashboard/">developer console</a> and follow the <a href="/docs/api/">REST API</a>.</p>
    </>,
  },
  {
    group: "For agents", slug: "agents", title: "For agents", summary: "llms.txt, an MCP server and a pay-per-minute example for AI agents and compute providers.",
    body: <>
      <h2>Give your coding agent the docs</h2>
      <p><a href="/llms.txt">{LLMS_URL}</a></p>
      <p><button type="button" className="boton" data-copy={LLMS_URL}>Copy llms.txt URL</button></p>
      <p>The complete reference is at <a href="/llms-full.txt">/llms-full.txt</a>.</p>
      <h2>MCP server for Claude and Cursor</h2>
      <p>Clone the <a href={REPO}>repository</a>, run <code>npm install --ignore-scripts &amp;&amp; npm run build</code> and add:</p>
      <Code>{MCP_CONFIG}</Code>
      <Table head={["Tool", "What it does"]} rows={MCP_TOOLS} />
      <p>The tools act for the payee. None of them can spend a payer's money.</p>
      <h2>Agent pay-per-minute</h2>
      <p>An agent or compute provider opens a session with 10-second intervals, watches them run, settles and prints the receipt. A person pays from the printed link.</p>
      <Code>{AGENT_COMMAND}</Code>
      <p><a href={`${REPO}/tree/main/examples/agent-meter`}>Source and instructions</a>.</p>
    </>,
  },
  {
    group: "Protocol", slug: "architecture", title: "Architecture", summary: "The time layer, the Soroban payment channel and who can do what.",
    body: <>
      <h2>Layers</h2>
      <ul>
        <li><b>Soroban channel</b>: one contract per session holds the deposit. A fork of <code>one-way-channel</code> that adds an operator and a fee.</li>
        <li><b>MPP channel</b>: the payer signs a running total off chain; only the close goes on chain.</li>
        <li><b>Time layer</b>: the clock, pause, one signed heartbeat per interval, close and recovery.</li>
        <li><b>Platform</b>: accounts, projects, API keys, webhooks and receipts.</li>
      </ul>
      <h2>Who can do what</h2>
      <Table head={["Party", "Can", "Cannot"]} rows={[
        ["Payer", "Start, pause, stop and recover the deposit", "Take back what was already signed"],
        ["Payee", "Pause, resume and close", "Charge more than what was signed"],
        ["Operator", "Close with any signed amount", "Send money to another account"],
      ]} />
      <p>Messages, states and rounding are in <a href={`${REPO}/blob/main/SPEC.md`}>SPEC.md</a> (Spanish); the contract changes are in <a href={`${REPO}/blob/main/contracts/README.md`}>contracts/README.md</a>.</p>
    </>,
  },
  {
    group: "Protocol", slug: "judges", title: "Judges guide", summary: "Stellar Hacks: Full Orbit: evidence, walkthrough and design decisions.",
    body: <>
      <h2>Scoring criteria</h2>
      <Table head={["Criterion", "Points", "Evidence"]} rows={[
        ["Working product", "30", "Passkey or Freighter payer, live meter, settlement, recovery and receipt, on Testnet"],
        ["Innovation", "25", "A time layer on payment channels, a contract with operator and fee, agent tools"],
        ["Market fit", "25", "REST API, webhooks, React component and MCP server for metered work; no production users yet"],
        ["Code quality", "20", "Typed end to end, small dependency set, tests and documented limits"],
      ]} />
      <h2>3-minute walkthrough</h2>
      <ol>
        <li><a href="/app/">Sign up</a> with a passkey.</li>
        <li>In <b>Wallet</b>, press <b>Get test USDC</b>.</li>
        <li>Create a session with the 10-second interval and pay it from a private window.</li>
        <li>Close the payer's tab, open the link again and choose <b>Continue with my passkey</b>, then <b>Recover my deposit</b>.</li>
        <li>Open the receipt.</li>
        <li>In the <a href="/dashboard/">developer console</a>, create a key and try the <a href="/docs/agents/">API or MCP server</a>.</li>
      </ol>
      <h2>Proof on chain</h2>
      <p><a href={PROOF}>A live charge</a> (<code>e54d8739…</code>): 12.00 USDC deposited, 2.00 charged: 1.95 to the payee plus 0.05 platform fee (2.5%), and 10.00 returned to the payer.</p>
      <p>Channel WASM SHA-256: <code>a3189d09…a482</code>.</p>
      <p>The full evidence table, 13 transactions and architecture decisions are in <a href={`${REPO}/blob/main/JUDGES.md`}>JUDGES.md</a>.</p>
    </>,
  },
  {
    group: "Build", slug: "inicio", title: "SDK quickstart", summary: "Install, start the server and charge the first session.",
    body: <>
      <p>You need Node 22.23.4 or newer and a browser with passkeys. The packages are <b>not on npm yet</b>: they are built from the repository.</p>
      <h2>1. Pack</h2>
      <Code>{`git clone ${REPO}.git
cd time-meter
npm install --ignore-scripts
npm run pack   # leaves the packages in release/`}</Code>
      <h2>2. Install in your project</h2>
      <p>Copy <code>release/</code> into your project.</p>
      <Code>{`npm install --ignore-scripts --legacy-peer-deps ./release/stellar-mpp-0.7.1-main.59a6c8d.tgz ./release/time-meter-protocol-0.1.0.tgz ./release/time-meter-server-0.1.0.tgz ./release/time-meter-client-0.1.0.tgz @stellar/stellar-sdk@17.5.0 mppx@0.13.4 smart-account-kit@0.11.1 viem@2.58.15`}</Code>
      <h2>3. Server</h2>
      <Code>{`import { Keypair } from "@stellar/stellar-sdk";
import { createMeter, createRelayerProxy, fileStore, toNodeHandler } from "@time-meter/server";

const payee = Keypair.fromSecret(process.env.PAYEE_SECRET);
const meter = createMeter({
  baseUrl: "http://localhost:3000/time",
  payee,
  store: fileStore("time-meter.json"),
  onStateChange: (s) => console.log(s.sessionId, s.state),
});
await meter.start();
const handler = toNodeHandler(meter.handle); // mount it at /time
const relayer = toNodeHandler(createRelayerProxy()); // mount it at /relayer (the public relayer blocks browsers)

const { url } = await meter.createSession({
  payee: payee.publicKey(),
  ratePerHour: "20.00",
  granularitySec: 60,
  maxDurationSec: 3600,
});`}</Code>
      <h2>4. Browser</h2>
      <p><code>kit</code> is a Testnet <code>SmartAccountKit</code> already connected to the payer's wallet, with <code>relayerUrl</code> pointing at your <code>/relayer</code>.</p>
      <Code>{`import { createClient, smartAccountWallet } from "@time-meter/client";

const client = createClient({
  wallet: smartAccountWallet(kit),
  storage: sessionStorage,
  expectedPayee: payee,
  maxRatePerHour: "20.00",
});
const run = await client.join(url); // confirm with the passkey
await run.start();
// ...
await run.stop(); // charges what was used and returns the rest`}</Code>
      <p>The <a href={`${REPO}/blob/main/docs/integration.md`}>full guide</a> covers the payee account, the test money and the HTML page.</p>
    </>,
  },
  {
    group: "Protocol", slug: "conceptos", title: "Concepts", summary: "Session, deposit, interval, pause and return.",
    body: <>
      <h2>Session</h2><p>One charge by time, with its hourly rate, interval and maximum duration. Each has a link.</p>
      <h2>Deposit</h2><p>The most it can cost: rate times maximum duration. It is set aside before starting and sits in a contract on the network, not with Maria.</p>
      <h2>Interval</h2><p>Time is charged in full blocks. With 60-second intervals, 2 minutes 50 seconds cost 2 minutes.</p>
      <h2>Authorization</h2><p>At the end of each interval, the payer's browser signs the running total. It never signs more than its own clock shows.</p>
      <h2>Pause</h2><p>Either side can pause, and only the side that paused can resume. If an authorization is missing, the session pauses itself.</p>
      <h2>Close and return</h2><p>On close, the payee receives what was authorized and the rest goes back. If the payee does not respond, the payer can recover the deposit after a waiting period.</p>
    </>,
  },
  {
    group: "Build", slug: "sdk", title: "SDK reference", summary: "createMeter, createClient and their methods.",
    body: <>
      <h2>Server: <code>createMeter(options)</code></h2>
      <Table head={["Option", "What it is", "Default"]} rows={[
        ["baseUrl", "Public URL where the handler is mounted", "required"],
        ["payee", "Own mode: the payee's key; only charges for that account", "payee or operator"],
        ["operator", "Platform mode: closes for any payee, without being able to divert money", "the payee"],
        ["fee", "{ bps, recipient }: fee taken from what the payee receives, at most 1000", "none"],
        ["createTtlMs", "How long an unopened session lasts", "1 hour"],
        ["store", "Store with atomic updates, e.g. fileStore(path)", "required"],
        ["sponsor", "Account that pays network fees", "the operator"],
        ["graceSec", "Wait before pausing on a missing signature", "10"],
        ["abandonSec", "Wait before closing an abandoned session", "300"],
        ["refundWaitingPeriod", "Ledgers a refund without the payee waits", "720"],
        ["onStateChange", "Called on every state change", "—"],
        ["onError", "Background errors", "—"],
      ]} />
      <Table head={["Method", "What it does"]} rows={[
        ["createSession(data)", "Creates the session and returns { id, url }"],
        ["get(id)", "Current state"],
        ["pause(id) / resume(id)", "Pause and resume from the payee side"],
        ["close(id)", "Closes with what was authorized"],
        ["handle(request)", "Request → Response handler"],
        ["start() / stop()", "Starts or stops the background clock"],
      ]} />
      <p><code>createRelayerProxy()</code> returns a handler that forwards smart wallet deployments to the public relayer, which rejects browsers (CORS). Add your own authentication and rate limit.</p>
      <h2>Browser: <code>createClient(options)</code></h2>
      <Table head={["Option", "What it is"]} rows={[
        ["wallet", "smartAccountWallet(kit): the payer"],
        ["storage", "sessionStorage: where the temporary key lives"],
        ["expectedPayee", "Rejects any other payee"],
        ["maxRatePerHour", "Rejects a higher rate"],
        ["maxFeeBps", "Rejects a higher fee"],
        ["onUpdate / onError", "State changes and errors"],
      ]} />
      <Table head={["Method", "What it does"]} rows={[
        ["join(url)", "Sets aside the maximum and returns the running session"],
        ["run.start() / pause() / resume()", "Drives the clock"],
        ["run.stop()", "Charges what was used and returns the rest"],
        ["run.detach()", "Stops watching without closing"],
        ["startRefund(channel, submit)", "First step to recover without the payee"],
        ["refund(channel, submit)", "Second step, once the wait is over"],
      ]} />
    </>,
  },
  {
    group: "Build", slug: "api", title: "REST API", summary: "Hosted REST API, and the time-meter/2 protocol.",
    body: <>
      <h2>Project API (hosted)</h2>
      <p>Create a project and a key in the <a href="/dashboard/">dashboard</a>. The key belongs on your server only: never in the browser or the code.</p>
      <Table head={["Request", "What for"]} rows={ENDPOINTS} />
      <Code>{`curl https://maria-protocol.up.railway.app/api/v1/sessions \\
  -H "authorization: Bearer $MARIA_API_KEY" \\
  -d '{"name":"Room 2","rate":"20.00","minutes":60,"granularitySec":60}'`}</Code>
      <p>Send the response's <code>url</code> to the payer. Amounts are in base units (7 decimals). The project's address gets paid. Each project allows 120 requests per minute. Creating is not idempotent: if a request is cut off, check the list before repeating it. Changes are sent to your <a href="/docs/webhooks/">webhook</a>.</p>
      <h2>Errors of this API</h2>
      <p><code>{`{ "error", "message" }`}</code>: <code>llave_invalida</code> (401, bad key), <code>dato_invalido</code> (400, bad input), <code>no_existe</code> (404, not found), <code>bad_state</code> (409), <code>wallet_sin_usdc</code> (409, address cannot receive USDC), <code>demasiados_pedidos</code> (429, rate limit).</p>
      <h2>Per-session API</h2>
      <p>The SDK uses it from the payer's browser.</p>
      <Table head={["Request", "What for"]} rows={[
        ["GET /time/s/:id", "Read the state"],
        ["POST /time/s/:id/channel", "Set aside the maximum (deploys the channel)"],
        ["POST /time/s/:id/control", "start, pause, resume or stop, signed"],
        ["POST /time/s/:id/heartbeat", "Authorize the running total (MPP channel)"],
      ]} />
      <h2>Read</h2>
      <Code>{`curl https://your-server.example/time/s/SESSION_ID`}</Code>
      <Code>{`{
  "v": "time-meter/2",
  "state": "running",
  "ratePerHour": "200000000",
  "deposit": "200000000",
  "runningMs": 125000,
  "signedAmount": "6666666",
  "settlementTx": null
}`}</Code>
      <p>Amounts are integers in base units (USDC uses 7 decimals). The full format is in <a href={`${REPO}/blob/main/SPEC.md`}>SPEC.md</a> (Spanish).</p>
      <h2>Control</h2>
      <Code>{`{ "v": "time-meter/2", "action": "pause", "seq": 2, "signature": "<128 hex>" }`}</Code>
    </>,
  },
  {
    group: "Build", slug: "react", title: "React <TimeMeter />", summary: "<TimeMeter /> with a preview of each state.", script: "/preview.js",
    body: <>
      <Code>{`import { createClient, smartAccountWallet, testnetSubmit } from "@time-meter/client";
import { TimeMeter } from "@time-meter/react";

const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });

<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} onEnd={(s) => console.log(s.state)} />`}</Code>
      <h2>Preview</h2>
      <p className="nota">This is the component's real view with simulated data: no money moves.</p>
      <div className="vista" id="vista"><p className="nota">Loading the preview… It needs JavaScript.</p></div>
    </>,
  },
  {
    group: "Build", slug: "webhooks", title: "Webhooks", summary: "Signed events to your server, with retries.",
    body: <>
      <p>Save an <code>https</code> URL in the project, in the <a href="/dashboard/">dashboard</a>. You get a secret, once. We send the changes of the sessions created with that project's API.</p>
      <Table head={["Type", "When"]} rows={[
        ["session.created", "The link was created"],
        ["session.funded", "The payer set aside the maximum"],
        ["session.running / session.paused", "The clock started or stopped"],
        ["session.closing", "The charge is being sent"],
        ["session.settled", "Charged"],
        ["session.refunded", "Everything went back to the payer"],
        ["session.expired", "Disabled or never opened"],
      ]} />
      <h2>Body</h2>
      <Code>{`{ "id": "evt_…", "type": "session.settled", "createdAt": "2026-12-24T18:00:00.000Z",
  "data": { "projectId": "…", "session": { "id": "…", "state": "settled",
    "total": "10000000", "fee": "0", "net": "10000000", "tx": "…" } } }`}</Code>
      <h2>Verify the signature</h2>
      <p>The <code>Time-Meter-Signature</code> header carries <code>t=seconds,v1=hex</code>. Compute the HMAC over the body <b>exactly as it arrived</b>.</p>
      <Code>{`import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, header, rawBody) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((part) => part.split("=")));
  const expected = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && v1?.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}`}</Code>
      <h2>Retries</h2>
      <p>Answer with a 2xx within 10 seconds. Otherwise we retry after 10 seconds, 1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours; then it is marked as failed. We do not follow redirects or call internal addresses.</p>
      <p>An event may arrive <b>more than once</b> and <b>out of order</b>: store the <code>id</code> so you do not process it twice, and read the session if order matters.</p>
    </>,
  },
  {
    group: "Build", slug: "errores", title: "Errors", summary: "Server and client codes.",
    body: <>
      <p>The server answers <code>{`{ "v", "error", "message" }`}</code>.</p>
      <h2>Server</h2>
      <Table head={["Code", "Meaning"]} rows={[
        ["bad_version", "Unknown protocol version"],
        ["bad_request", "Malformed message or internal error"],
        ["bad_signature", "The signature does not match the session"],
        ["bad_seq", "Repeated or old control"],
        ["bad_state", "Not possible in the current state"],
        ["bad_channel", "What is on chain does not match the session"],
        ["bad_amount", "The authorization is not for the exact running total"],
        ["not_due", "Not time to authorize yet"],
        ["not_found", "The session does not exist"],
      ]} />
      <h2>Client (<code>MeterError.code</code>)</h2>
      <Table head={["Code", "Meaning"]} rows={[
        ["untrusted_session", "The server asked for something other than agreed: it is not signed"],
        ["pending_deposit", "There is an unconfirmed deposit; recover it before repeating"],
        ["foreign_session", "Another browser opened the session"],
        ["rejected", "The server rejected the signature"],
      ]} />
    </>,
  },
  {
    group: "Protocol", slug: "seguridad", title: "Limits and risk", summary: "What each side can lose and what is not covered.",
    body: <>
      <Table head={["Side", "Most it can lose"]} rows={[
        ["Payer", "What they authorized, never more than the deposit"],
        ["Payee", "One interval plus the grace period without authorization"],
      ]} />
      <h2>Known limits</h2>
      <ul>
        <li>The payment contract is not audited.</li>
        <li>The server is a single process: the clock and locks live in it.</li>
        <li>If the payee loses their storage, they lose what they had not collected.</li>
        <li>If the payer asks for a refund and the server is down for the whole window, they can recover everything.</li>
        <li>The temporary key lives in <code>sessionStorage</code>; if stolen, it can only pay that payee, up to the deposit.</li>
        <li>In own mode the server holds the payee's key. In platform mode it holds only the operator's, which can close for less than authorized but cannot divert money.</li>
      </ul>
    </>,
  },
  {
    group: "Protocol", slug: "mainnet", title: "Mainnet and security", summary: "What is missing before using real money.",
    body: <>
      <p className="aviso"><b>Not possible today.</b> The network is fixed to Testnet.</p>
      <ul>
        <li>Contract audit.</li>
        <li>Server keys held in a key management service (KMS).</li>
        <li>An account or service that pays network fees: Friendbot does not exist on mainnet.</li>
        <li>Monitoring, backups and several instances with atomic storage.</li>
        <li>Legal review in Costa Rica, especially if a fee is charged.</li>
      </ul>
    </>,
  },
];

const ORDER = ["", "quickstart", "api", "react", "webhooks", "inicio", "sdk", "errores", "agents",
  "architecture", "conceptos", "seguridad", "mainnet", "judges"];
export const DOCS: Doc[] = ORDER.map((slug) => PAGES.find((page) => page.slug === slug)!);
