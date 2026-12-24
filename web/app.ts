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
    log("Creando la passkey y la smart wallet…");
    const made = await kit.createWallet("Time Meter prueba", `prueba ${new Date().toLocaleTimeString()}`, { autoSubmit: true });
    if (!made.submitResult?.success) throw new Error(String(made.submitResult?.error ?? "No se desplegó la wallet"));
    log(`Wallet creada: ${link("contract", made.contractId)}`, "ok");
    log("Poniendo 10 USDC de prueba (tarda unos 30 s)…");
    await fundWallet(made.contractId, 10);
    log("Wallet con 10 USDC.", "ok");
    open.disabled = false;
  } catch (error) {
    fail(error);
    create.disabled = false;
  }
};

open.onclick = async () => {
  open.disabled = true;
  try {
    log("Creando la sesión (1 USDC cada 10 s, máximo 6)…");
    const response = await fetch("/time/demo", { method: "POST" });
    if (!response.ok) throw new Error(`El servidor respondió ${response.status}`);
    const { url, payee } = await response.json();
    let shown = 0;
    let stopping = false;
    const client = createClient({
      wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee,
      maxRatePerHour: "360.00", onError: fail,
      onUpdate: (session) => {
        while (shown < session.signedIntervals) {
          shown++;
          log(`Latido ${shown} firmado sin passkey (acumulado ${formatUnits(BigInt(session.signedAmount))} USDC)`, "ok");
        }
        if (shown >= 2 && !stopping) void finish();
      },
    });
    log("Confirmá con huella o rostro para abrir el canal…");
    const run = await client.join(url);
    log(`Canal abierto con 6 USDC: ${link("contract", run.channel)}`, "ok");
    await run.start();
    log("Reloj corriendo. Dejá la pantalla encendida unos 25 s.");

    async function finish() {
      stopping = true;
      try {
        const end = await run.stop();
        log(`Sesión ${end.state === "settled" ? "liquidada" : end.state}: ${link("tx", end.settlementTx!)}`, "ok");
        const wallet = await usdcOf(kit.contractId!);
        const { usdc } = await (await fetch("/time/demo/payee")).json();
        log(`Saldos: tu wallet ${wallet} USDC · cobrador ${usdc} USDC`, "ok");
        log("Prueba completa ✔", "ok");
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
log(`Listo en ${escape(location.hostname)}. Passkeys: ${window.PublicKeyCredential ? "disponibles" : "NO disponibles"}. Buffer global: ${"Buffer" in globalThis ? "sí" : "no"}.`);
