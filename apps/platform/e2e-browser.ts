// Punta a punta en un navegador Chromium sin ventana, contra Testnet: cobrador y pagador con
// passkey (autenticador virtual), comisión de 2,5 %, y capturas de cada pantalla.
// Antes: npm run site:build. Levanta su propio servidor con una base temporal.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { newAccount, usdcOf } from "../../web/testnet.ts";

const BROWSER = process.env.BROWSER_PATH ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const BASE = "http://localhost:4173";
const root = fileURLToPath(new URL("../..", import.meta.url));
const shots = join(root, "docs/capturas");
const temp = mkdtempSync(join(tmpdir(), "tm-e2e-"));

const feeAccount = await newAccount();
const server = spawn(process.execPath, ["--import", "tsx", "apps/platform/server/main.ts"], {
  cwd: root, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, DATA_DIR: join(temp, "db"), FEE_BPS: "250", FEE_RECIPIENT: feeAccount.publicKey() },
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));
const browser = spawn(BROWSER, [
  "--headless=new", "--remote-debugging-port=9334", `--user-data-dir=${join(temp, "perfil")}`,
  "--no-first-run", "--disable-background-networking", "--disable-sync",
  // Dos pestañas a la vez: ninguna debe frenar sus temporizadores por estar detrás.
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "about:blank",
], { stdio: "ignore" });

async function until<T>(label: string, check: () => Promise<T | false | undefined>, seconds = 120): Promise<T> {
  for (let i = 0; i < seconds * 4; i++) {
    const value = await check().catch(() => undefined);
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`Tiempo agotado: ${label}`);
}

const errors: string[] = [];
try {
  await until("servidor", async () => (await fetch(BASE)).ok, 60);
  const version = await until("navegador", async () => (await fetch("http://127.0.0.1:9334/json/version")).json(), 30);
  const socket = new WebSocket((version as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  let id = 0;
  const waiting = new Map<number, (message: any) => void>();
  const names = new Map<string, string>();
  socket.addEventListener("message", (event) => {
    const m = JSON.parse(String(event.data));
    if (m.id) return waiting.get(m.id)?.(m);
    const who = names.get(m.sessionId);
    if (m.method === "Runtime.exceptionThrown") errors.push(`${who}: ${m.params.exceptionDetails.exception?.description}`);
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      errors.push(`${who}: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
    }
  });
  const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((resolve, reject) => {
    waiting.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

  /** Una "persona": contexto propio (cookies y almacenamiento aparte) y su autenticador. */
  async function person(name: string) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    names.set(sessionId, name);
    const cdp = (method: string, params: object = {}) => send(method, params, sessionId);
    for (const domain of ["Page", "Runtime", "Log"]) await cdp(`${domain}.enable`);
    await cdp("WebAuthn.enable");
    await cdp("WebAuthn.addVirtualAuthenticator", { options: {
      protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    const size = (width: number) => cdp("Emulation.setDeviceMetricsOverride",
      { width, height: width < 500 ? 844 : 800, mobile: width < 500, deviceScaleFactor: 1 });
    await size(390);
    const run = async (expression: string) =>
      (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
    const text = () => run("document.body.innerText") as Promise<string>;
    const sees = (what: string, seconds?: number) =>
      until(`${name} ve "${what}"`, async () => (await text()).toLowerCase().includes(what.toLowerCase()), seconds)
        .catch(async (error) => {
          throw new Error(`${error.message}\n--- pantalla ---\n${(await text()).slice(0, 1500)}`);
        });
    return {
      run, text, sees,
      go: (path: string) => cdp("Page.navigate", { url: new URL(path, BASE).href }),
      click: (label: string) => until(`${name} toca "${label}"`, () => run(
        `(()=>{const b=[...document.querySelectorAll("button,a.boton")].find(e=>e.textContent.trim().startsWith(${JSON.stringify(label)})&&!e.disabled);
          if(!b)return false;b.click();return true})()`) as Promise<boolean>),
      async shot(screen: string) {
        for (const [device, width] of [["celular", 390], ["compu", 1280]] as const) {
          await size(width);
          await sleep(250);
          const wide = await run("document.documentElement.scrollWidth");
          if (wide > width) errors.push(`${screen} ${device}: se desborda (${wide}px)`);
          const image = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 70, captureBeyondViewport: true });
          writeFileSync(join(shots, `${device}-${screen}.jpg`), Buffer.from(image.data, "base64"));
        }
        await size(390);
      },
    };
  }

  mkdirSync(shots, { recursive: true });
  const payee = await person("cobrador");
  const payer = await person("pagador");
  const step = (message: string) => console.log("✔", message);

  await payee.go("/app/");
  await payee.sees("Entrá para cobrar");
  await payee.shot("app-entrar");
  await payee.click("Crear mi cuenta");
  await payee.sees("Creá tu primera sesión");
  await payee.shot("app-vacio");
  step("cuenta de cobro creada con passkey y sesión iniciada");

  async function newSession(name: string) {
    await payee.go("/app/nueva");
    await payee.sees("Nueva sesión");
    await payee.run(`(()=>{const f=document.querySelector("form");f.name.value=${JSON.stringify(name)};
      f.rate.value="360";f.minutes.value="2";f.granularity.value="10"})()`);
    if (name === "Tutoría de cálculo") await payee.shot("app-nueva");
    await payee.click("Crear link");
    await payee.sees("Esperando que la abran");
    return (await payee.run("location.pathname.split('/').pop()")) as string;
  }

  const first = await newSession("Tutoría de cálculo");
  await payee.sees("Desactivar link");
  await until("código QR", () => payee.run(`!!document.querySelector(".qr svg")`));
  await payee.shot("app-link");
  await payee.go("/app/");
  await payee.sees("Pendientes");
  await payee.shot("app-pendiente");

  await payer.go(`/s/${first}`);
  await payer.sees("Máximo que apartás");
  await payer.sees("2,5 %");
  await payer.shot("pagar-antes");
  await payer.click("Pagar con huella o rostro");
  await payer.sees("Conseguir dinero de prueba", 150);
  await payer.shot("pagar-sin-saldo");
  await payer.click("Conseguir dinero de prueba");
  await payer.sees("Depositar 12.00 USDC", 180);
  await payer.shot("pagar-apartar");
  await payer.click("Depositar");
  await payer.sees("Empezar", 90);
  await payer.click("Empezar");
  await payer.sees("Corriendo");
  step("el pagador aceptó, apartó 12 USDC y arrancó el reloj");
  await sleep(23_000);
  await payer.shot("pagar-corriendo");
  await payee.go(`/app/s/${first}`);
  await payee.sees("Corriendo");
  await payee.shot("app-corriendo");
  await payee.click("Pausar");
  await payer.sees("Pausada por el cobrador", 20);
  await payee.click("Reanudar");
  await payer.sees("Corriendo", 20);
  step("el cobrador pausó y reanudó; el pagador lo vio");
  await payer.click("Terminar");
  await payer.sees("Liquidada", 90);
  await payer.click("Ver el recibo");
  await payer.sees("Recibió quien cobra");
  await payer.shot("recibo");
  await payee.sees("Cobrada", 20);
  await payee.shot("app-cobrada");
  const receipt = await (await fetch(`${BASE}/api/public/sessions/${first}`)).json();
  assert.equal(receipt.state, "settled");
  assert.ok(BigInt(receipt.total) >= 20_000_000n, "se cobraron al menos 2 intervalos");
  assert.equal(BigInt(receipt.total) + BigInt(receipt.returned), 120_000_000n);
  const units = async (address: string) => BigInt(Math.round((await usdcOf(address)) * 1e7));
  assert.equal(await units(receipt.payee), BigInt(receipt.net));
  assert.equal(await units(feeAccount.publicKey()), BigInt(receipt.fee));
  step(`terminó el pagador: cobrado ${receipt.total}, comisión ${receipt.fee}, cuadra en la red · tx ${receipt.tx}`);

  /** Con la cuenta ya creada: recarga si no alcanza y aparta. */
  async function deposit(id: string) {
    await payer.go(`/s/${id}`);
    await payer.click("Ya tengo cuenta");
    const offer = await until("saldo", async () => {
      const screen = await payer.text();
      return screen.includes("hacen falta") ? "recargar" : screen.includes("Depositar 12.00") && "listo";
    }, 90).catch(async (error) => {
      throw new Error(`${error.message}\n--- pantalla ---\n${await payer.text()}`);
    });
    if (offer === "recargar") await payer.click("Conseguir dinero de prueba");
    await payer.sees("Depositar 12.00", 180);
    await payer.click("Depositar");
    await payer.sees("Empezar", 90);
  }

  const second = await newSession("Sala de coworking");
  await deposit(second);
  await payer.click("Empezar");
  await payer.sees("Corriendo");
  await sleep(12_000);
  await payee.go(`/app/s/${second}`);
  await payee.click("Cortar y cobrar");
  await payee.sees("Cobrada", 90);
  await payer.sees("Liquidada", 30);
  step("cortó el cobrador con la misma cuenta de pago; ambos vieron el final");

  const third = await newSession("Proyector");
  await deposit(third);
  await payer.sees("Recuperar mi depósito");
  await payer.click("Recuperar mi depósito");
  // El cobrador detecta el pedido en la red y cierra: el depósito vuelve sin esperar la hora.
  await payer.sees("Reembolsada", 90);
  step("«Recuperar» firmó close_start y el depósito volvió completo");

  const fourth = await newSession("Consulta");
  await payee.click("Desactivar link");
  await payee.sees("Desactivada", 20);
  await payer.go(`/s/${fourth}`);
  await payer.sees("Este link ya no está activo");
  await payer.shot("pagar-desactivado");
  await payer.go("/s/AAAAAAAAAAAAAAAAAAAAAA");
  await payer.sees("Este link no existe");
  await payer.shot("pagar-no-existe");
  step("link desactivado y link inexistente");

  await payee.go("/app/historial");
  await payee.sees("Descargar CSV");
  await payee.shot("app-historial");
  const csv = await payee.run(`fetch("/api/sessions.csv").then(r=>r.text())`) as string;
  assert.equal(csv.trim().split("\r\n").length, 5);
  await payee.go("/app/");
  await payee.sees("Terminadas");
  await payee.shot("app-inicio");
  await payee.click("Salir").catch(() => payee.run(`document.querySelector(".cuenta button").click()`));
  await payee.sees("Entrá para cobrar", 20);
  await payee.click("Ya tengo cuenta");
  await payee.sees("Tutoría de cálculo", 60);
  step("historial, CSV, salir y volver a entrar");

  // Esperados: el 401 al entrar sin sesión y el 404 del link inexistente,
  // También el 402 de cada latido: así pide MPP la firma.
  const unexpected = errors.filter((e) => !(e.includes("401") && e.includes("/api/me")) &&
    !(e.includes("402") && e.includes("/heartbeat")) &&
    !(e.includes("404") && e.includes("AAAAAAAAAAAAAAAAAAAAAA")));
  console.log(`errores de consola: ${unexpected.length}`);
  for (const error of unexpected) console.log(" -", error);
  socket.close();
} catch (error) {
  console.error("FALLÓ:", error);
  console.log("errores de consola:", errors);
  process.exitCode = 1;
} finally {
  console.log("--- servidor ---\n" + serverLog.split("\n").filter((l) => !/Warning|trace-warnings/.test(l)).slice(-15).join("\n"));
  browser.kill();
  server.kill();
  await sleep(1000);
  rmSync(temp, { recursive: true, force: true });
}
