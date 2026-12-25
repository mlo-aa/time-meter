// Página mínima para probar el flujo con una passkey real. Sin diseño a propósito.
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { createClient, smartAccountWallet } from "../packages/client/src/index.ts";
import { PASSPHRASE, RPC_URL, formatUnits } from "../packages/protocol/src/index.ts";
import { fundWallet, usdcOf } from "./testnet.ts";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const create = $("create") as HTMLButtonElement;
const open = $("open") as HTMLButtonElement;
const link = (kind: string, id: string) =>
  `<a href="https://stellar.expert/explorer/testnet/${kind}/${id}" target="_blank" rel="noopener">${id}</a>`;

function log(html: string, cls = "") {
  const line = document.createElement("li");
  line.innerHTML = html;
  line.className = cls;
  $("log").append(line);
  line.scrollIntoView({ block: "nearest" });
}
const escape = (value: unknown) =>
  String(value instanceof Error ? value.message : value).replace(/[<>&]/g, (c) => `&#${c.charCodeAt(0)};`);
const fail = (error: unknown) => {
  console.error(error);
  log(`ERROR: ${escape(error)}`, "error");
};

const kit = new SmartAccountKit({
  rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${location.origin}/time/relayer`,
  storage: new MemoryStorage(), rpId: location.hostname, allowedOrigins: [location.origin],
  webAuthn: (globalThis as { testWebAuthn?: never }).testWebAuthn,
});

create.onclick = async () => {
  create.disabled = true;
  try {
    log("Creating the passkey and smart wallet…");
    const made = await kit.createWallet("Time Meter demo", `demo ${new Date().toLocaleTimeString()}`, { autoSubmit: true });
    if (!made.submitResult?.success) throw new Error(String(made.submitResult?.error ?? "The wallet was not deployed"));
    log(`Wallet created: ${link("contract", made.contractId)}`, "ok");
    log("Adding 10 test USDC (about 30 s)…");
    await fundWallet(made.contractId, 10);
    log("Wallet has 10 USDC.", "ok");
    open.disabled = false;
  } catch (error) {
    fail(error);
    create.disabled = false;
  }
};

open.onclick = async () => {
  open.disabled = true;
  try {
    log("Creating the session (1 USDC every 10 s, 6 max)…");
    const response = await fetch("/time/demo", { method: "POST" });
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    const { url, payee } = await response.json();
    let shown = 0;
    let stopping = false;
    const client = createClient({
      wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee,
      maxRatePerHour: "360.00", onError: fail,
      onUpdate: (session) => {
        while (shown < session.signedIntervals) {
          shown++;
          log(`Heartbeat ${shown} signed without passkey (total ${formatUnits(BigInt(session.signedAmount))} USDC)`, "ok");
        }
        if (shown >= 2 && !stopping) void finish();
      },
    });
    log("Confirm with fingerprint or face to open the channel…");
    const run = await client.join(url);
    log(`Channel open with 6 USDC: ${link("contract", run.channel)}`, "ok");
    await run.start();
    log("Clock running. Keep the screen on for about 25 s.");

    async function finish() {
      stopping = true;
      try {
        const end = await run.stop();
        log(`Session ${end.state}: ${link("tx", end.settlementTx!)}`, "ok");
        const wallet = await usdcOf(kit.contractId!);
        const { usdc } = await (await fetch("/time/demo/payee")).json();
        log(`Balances: your wallet ${wallet} USDC · payee ${usdc} USDC`, "ok");
        log("Demo complete ✔", "ok");
      } catch (error) {
        fail(error);
      }
    }
  } catch (error) {
    fail(error);
    open.disabled = false;
  }
};

// Despierta al servidor ya: en frío tarda, y Safari exige pedir la passkey poco después del toque.
void fetch("/time/demo/payee").catch(() => {});

window.addEventListener("unhandledrejection", (e) => fail(e.reason));
log(`Ready on ${escape(location.hostname)}. Passkeys: ${window.PublicKeyCredential ? "available" : "NOT available"}.`);
