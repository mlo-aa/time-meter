import type { ReactNode } from "react";
import { DEMO, REPO } from "../layout.tsx";

export interface Doc {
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

export const DOCS: Doc[] = [
  {
    slug: "", title: "Documentation", summary: "Where to start.",
    body: <>
      <p>Time Meter charges by time in USDC on Stellar. The payer sets aside a maximum, the amount runs in intervals and what is not used goes back.</p>
      <p>There are two ways to integrate it:</p>
      <ul>
        <li><a href="/docs/api/">Hosted REST API</a>: an API key and webhooks, with no Stellar code.</li>
        <li><a href="/docs/inicio/">Self-hosted SDK</a>: from an empty project to a charged session.</li>
      </ul>
      <ul>
        <li><a href="/docs/conceptos/">Concepts</a>: the ideas, without jargon.</li>
        <li><a href={DEMO}>Live demo</a> and <a href={REPO}>source code</a>.</li>
      </ul>
      <p className="aviso">Stellar Testnet only. The payment contract is not audited: do not use it with real money.</p>
    </>,
  },
  {
    slug: "inicio", title: "SDK quickstart", summary: "Install, start the server and charge the first session.",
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
    slug: "conceptos", title: "Concepts", summary: "Session, deposit, interval, pause and return.",
    body: <>
      <h2>Session</h2><p>One charge by time, with its hourly rate, interval and maximum duration. Each has a link.</p>
      <h2>Deposit</h2><p>The most it can cost: rate times maximum duration. It is set aside before starting and sits in a contract on the network, not with Time Meter.</p>
      <h2>Interval</h2><p>Time is charged in full blocks. With 60-second intervals, 2 minutes 50 seconds cost 2 minutes.</p>
      <h2>Authorization</h2><p>At the end of each interval, the payer's browser signs the running total. It never signs more than its own clock shows.</p>
      <h2>Pause</h2><p>Either side can pause, and only the side that paused can resume. If an authorization is missing, the session pauses itself.</p>
      <h2>Close and return</h2><p>On close, the payee receives what was authorized and the rest goes back. If the payee does not respond, the payer can recover the deposit after a waiting period.</p>
    </>,
  },
  {
    slug: "sdk", title: "SDK reference", summary: "createMeter, createClient and their methods.",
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
    slug: "api", title: "HTTP API", summary: "Hosted REST API, and the time-meter/2 protocol.",
    body: <>
      <h2>Project API (hosted)</h2>
      <p>Create a project and a key in the <a href="/dashboard/">dashboard</a>. The key belongs on your server only: never in the browser or the code.</p>
      <Table head={["Request", "What for"]} rows={[
        ["POST /api/v1/sessions", "Create a session"],
        ["GET /api/v1/sessions", "The last 100 of the project"],
        ["GET /api/v1/sessions/:id", "One session"],
        ["POST /api/v1/sessions/:id/pause", "Pause (payee)"],
        ["POST /api/v1/sessions/:id/resume", "Resume what you paused"],
        ["POST /api/v1/sessions/:id/close", "Cut off and charge; if unopened, disables the link"],
      ]} />
      <Code>{`curl https://time-meter-production.up.railway.app/api/v1/sessions \\
  -H "authorization: Bearer $TIME_METER_KEY" \\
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
    slug: "react", title: "React component", summary: "<TimeMeter /> with a preview of each state.", script: "/preview.js",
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
    slug: "webhooks", title: "Webhooks", summary: "Signed events to your server, with retries.",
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
    slug: "errores", title: "Errors", summary: "Server and client codes.",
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
    slug: "seguridad", title: "Security and limits", summary: "What each side can lose and what is not covered.",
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
    slug: "mainnet", title: "Going to mainnet", summary: "What is missing before using real money.",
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
