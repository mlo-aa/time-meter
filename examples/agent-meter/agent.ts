// Un agente o proveedor de cómputo cobra por el tiempo que corre, con intervalos de 10 s.
//   MARIA_API_KEY=tm_test_... node examples/agent-meter/agent.ts
// Sin instalar nada: Node 22.23.4 o más nuevo ejecuta TypeScript directamente.
const API = (process.env.MARIA_API_URL ?? "https://maria-protocol.up.railway.app").replace(/\/+$/, "");
const KEY = process.env.MARIA_API_KEY;
const RUN_SECONDS = Number(process.env.RUN_SECONDS ?? 30);
const RATE = process.env.RATE ?? "36.00"; // USDC por hora: 0.10 cada 10 s
if (!KEY) {
  console.error("Set MARIA_API_KEY (create it at /dashboard/).");
  process.exit(1);
}

async function maria(path: string, body?: object) {
  const response = await fetch(`${API}/api/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${KEY}` },
    body: body && JSON.stringify(body),
    redirect: "error",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${data.message}`);
  return data;
}
const usdc = (units: string) => (Number(units) / 1e7).toFixed(2);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let session = await maria("/sessions", { name: "Agent compute job", rate: RATE, minutes: 5, granularitySec: 10 });
console.log(`Session ${session.id}`);
console.log(`Payer opens: ${session.url}`);
console.log(`Sets aside at most ${usdc(session.deposit)} USDC. Waiting for the payer to press Start…`);

const FINAL = ["settled", "refunded", "expired"];
const deadline = Date.now() + 10 * 60_000;
while (session.state !== "running" && !FINAL.includes(session.state)) {
  if (Date.now() > deadline) {
    await maria(`/sessions/${session.id}/close`, {});
    throw new Error("The payer did not start within 10 minutes; the session was closed.");
  }
  await wait(3000);
  session = await maria(`/sessions/${session.id}`);
}

// Acá iría el trabajo real. Se corta a los RUN_SECONDS de reloj cobrado.
let shown = -1;
while (!FINAL.includes(session.state) && session.runningMs < RUN_SECONDS * 1000) {
  const intervals = Math.floor(session.runningMs / 10_000);
  if (intervals !== shown) {
    shown = intervals;
    console.log(`${session.state}: ${intervals} intervals elapsed, ${usdc(session.total)} USDC authorized`);
  }
  await wait(2000);
  session = await maria(`/sessions/${session.id}`);
}

if (!FINAL.includes(session.state)) session = await maria(`/sessions/${session.id}/close`, {});
while (!FINAL.includes(session.state)) {
  await wait(3000);
  session = await maria(`/sessions/${session.id}`);
}

console.log(`\nReceipt (${session.state})`);
console.log(`  time      ${Math.floor(session.runningMs / 1000)} s`);
console.log(`  charged   ${usdc(session.total)} USDC`);
console.log(`  fee       ${usdc(session.fee)} USDC`);
console.log(`  you get   ${usdc(session.net)} USDC`);
console.log(`  returned  ${usdc(session.returned ?? "0")} USDC`);
console.log(`  receipt   ${API}/r/${session.id}`);
if (session.tx) console.log(`  tx        https://stellar.expert/explorer/testnet/tx/${session.tx}`);
export {};
