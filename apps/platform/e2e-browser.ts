// Punta a punta en un navegador Chromium sin ventana, contra Testnet: cobrador y pagador con
// passkey (autenticador virtual), comisión de 2,5 %, y capturas de cada pantalla.
// Antes: npm run site:build. Levanta su propio servidor con una base temporal.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Keypair, TransactionBuilder, hash } from "@stellar/stellar-sdk";
import { PASSPHRASE } from "@maria-protocol/protocol";
import { newAccount, usdcOf } from "../../web/testnet.ts";

const BROWSER = process.env.BROWSER_PATH ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const BASE = "http://localhost:4173";
const root = fileURLToPath(new URL("../..", import.meta.url));
const shots = join(root, "docs/capturas");
const temp = mkdtempSync(join(tmpdir(), "tm-e2e-"));

const feeAccount = await newAccount();
// La cuenta G de Varial; también es la administradora.
const gKey = await newAccount();

/** El servidor del integrador: falla el primer aviso para probar el reintento. */
const hooks: { headers: Record<string, any>; body: string; answered: number }[] = [];
const receiver = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const answered = hooks.length ? 200 : 500;
  hooks.push({ headers: req.headers, body, answered });
  res.writeHead(answered).end();
});
await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
const hookUrl = `http://localhost:${(receiver.address() as AddressInfo).port}/avisos`;
const server = spawn(process.execPath, ["--import", "tsx", "apps/platform/server/main.ts"], {
  cwd: root, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, DATA_DIR: join(temp, "db"), FEE_BPS: "250", FEE_RECIPIENT: feeAccount.publicKey(),
    ADMIN_ADDRESSES: gKey.publicKey() },
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));
const browsers: ReturnType<typeof spawn>[] = [];
const sockets: WebSocket[] = [];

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
  const names = new Map<string, string>();
  const bindings = new Map<string, (payload: string) => void>();
  /** Levanta un navegador con un perfil nuevo y devuelve cómo hablarle. */
  async function device(port: number, profile: string) {
    browsers.push(spawn(BROWSER, [
      "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${join(temp, profile)}`,
      "--no-first-run", "--disable-background-networking", "--disable-sync",
      // Dos pestañas a la vez: ninguna debe frenar sus temporizadores por estar detrás.
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "about:blank",
    ], { stdio: "ignore" }));
    const version = await until("navegador",
      async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), 30);
    const socket = new WebSocket((version as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl);
    sockets.push(socket);
    await new Promise((resolve) => socket.addEventListener("open", resolve));
    let id = 0;
    const waiting = new Map<number, (message: any) => void>();
    socket.addEventListener("message", (event) => {
      const m = JSON.parse(String(event.data));
      if (m.id) return waiting.get(m.id)?.(m);
      const who = names.get(m.sessionId);
      if (m.method === "Runtime.bindingCalled") bindings.get(m.sessionId)?.(m.params.payload);
      if (m.method === "Runtime.exceptionThrown") errors.push(`${who}: ${m.params.exceptionDetails.exception?.description}`);
      if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
        errors.push(`${who}: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
      }
    });
    return (method: string, params: object = {}, sessionId?: string) => new Promise<any>((resolve, reject) => {
      waiting.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  const main = await device(9334, "perfil");

  /** Una "persona": contexto propio (cookies y almacenamiento aparte) y su autenticador. */
  async function person(name: string, send = main) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    names.set(sessionId, name);
    const cdp = (method: string, params: object = {}) => send(method, params, sessionId);
    for (const domain of ["Page", "Runtime", "Log"]) await cdp(`${domain}.enable`);
    // Cada persona mira su propia pantalla: ninguna pestaña cuenta como oculta.
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
    await cdp("WebAuthn.enable");
    const { authenticatorId } = await cdp("WebAuthn.addVirtualAuthenticator", { options: {
      protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    const size = (width: number) => cdp("Emulation.setDeviceMetricsOverride",
      { width, height: width < 500 ? 844 : 900, mobile: width < 500, deviceScaleFactor: 1 });
    await size(390);
    const run = async (expression: string) =>
      (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
    const text = () => run("document.body.innerText") as Promise<string>;
    const sees = (what: string, seconds?: number) =>
      until(`${name} ve "${what}"`, async () => (await text()).toLowerCase().includes(what.toLowerCase()), seconds)
        .catch(async (error) => {
          throw new Error(`${error.message}\n--- pantalla ---\n${(await text()).slice(0, 1500)}`);
        });
    const signatures: string[] = [];
    /** Una extensión Varial de mentira: el mismo protocolo de mensajes, firmando con una llave real. */
    async function freighter(key: Keypair) {
      bindings.set(sessionId, (payload) => {
        const { id, type, blob, entryXdr, transactionXdr } = JSON.parse(payload);
        let answer: object;
        if (type === "SUBMIT_AUTH_ENTRY") {
          // Varial firma el hash de la preimagen que recibe.
          answer = { signedAuthEntry: Buffer.from(key.sign(hash(Buffer.from(entryXdr, "base64")))).toString("base64") };
        } else if (type === "SUBMIT_TRANSACTION") {
          const tx = TransactionBuilder.fromXDR(transactionXdr, PASSPHRASE);
          tx.sign(key);
          answer = { signedTransaction: tx.toXDR() };
        } else {
          answer = { signedBlob: Buffer.from(key.sign(hash(Buffer.from(`Stellar Signed Message:\n${blob}`)))).toString("base64") };
        }
        signatures.push(type);
        void run(`window.__firmado(${id}, ${JSON.stringify(answer)})`);
      });
      await cdp("Runtime.addBinding", { name: "__firmar" });
      await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `{
        const answer = (messagedId, data) => window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId, ...data }, location.origin);
        const address = ${JSON.stringify(key.publicKey())};
        window.__firmado = (id, data) => answer(id, { ...data, signerAddress: address });
        window.addEventListener("message", ({ data }) => {
          if (data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
          if (data.type.startsWith("SUBMIT_")) return window.__firmar(JSON.stringify({ ...data, id: data.messageId }));
          answer(data.messageId, { isConnected: true, isAllowed: true, publicKey: address,
            networkDetails: { network: "TESTNET", networkPassphrase: "Test SDF Network ; September 2015" } });
        });
      }` });
    }
    return {
      run, text, sees, cdp, freighter, signatures,
      passkeys: async () => (await cdp("WebAuthn.getCredentials", { authenticatorId })).credentials as any[],
      /** Como si la passkey hubiera llegado por sincronización (iCloud, Google). */
      receive: (credential: object) => cdp("WebAuthn.addCredential", { authenticatorId, credential }),
      go: (path: string) => cdp("Page.navigate", { url: new URL(path, BASE).href }),
      click: (label: string) => until(`${name} toca "${label}"`, () => run(
        `(()=>{const b=[...document.querySelectorAll("button,a.boton")].find(e=>e.textContent.trim().startsWith(${JSON.stringify(label)})&&!e.disabled);
          if(!b)return false;b.click();return true})()`) as Promise<boolean>),
      async shot(screen: string) {
        for (const [device, width] of [["celular", 390], ["compu", 1440]] as const) {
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

  const visitor = await person("visitante");
  await visitor.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  for (const [path, expected, screen] of [
    ["/", "Questions people ask", "portada"],
    ["/docs/react/", "TimeMeter", "docs-react"],
    ["/docs/", "For agents", "docs-inicio"],
    ["/docs/agents/", "Copy llms.txt URL", "docs-agentes"],
    ["/docs/mainnet/", "Stellar Testnet today", "docs-mainnet"],
    ["/ruta-que-no-existe", "Wrong turn", "no-existe"],
  ]) {
    await visitor.go(path);
    await visitor.sees(expected);
    await sleep(500);
    await visitor.shot(screen);
  }

  await payee.go("/app/entrar/?volver=/dashboard/");
  await payee.sees("Sign in to the dashboard");
  await payee.go("/app/");
  await payee.sees("Welcome back!");
  await payee.shot("app-entrar");
  await payee.click("Sign up");
  await payee.sees("Create your account");
  await payee.shot("app-registro");
  await payee.click("Create my account");
  await payee.sees("Create your first session");
  await payee.shot("app-vacio");
  step("cuenta de cobro creada con passkey y sesión iniciada");
  for (const [path, expected, screen] of [
    ["/app/historial", "No finished sessions yet", "app-historial-vacio"],
    ["/app/wallet", "Deposit address", "app-wallet"],
    ["/app/s/AAAAAAAAAAAAAAAAAAAAAA", "Not found", "app-sesion-no-existe"],
    ["/app/otra", "This page does not exist", "app-pagina-no-existe"],
  ]) {
    await payee.go(path);
    await payee.sees(expected);
    await payee.shot(screen);
  }

  async function newSession(name: string, payee_ = payee) {
    const payee = payee_;
    await payee.go("/app/nueva");
    await payee.sees("New session");
    await payee.run(`(()=>{const f=document.querySelector("form");f.name.value=${JSON.stringify(name)};
      f.rate.value="360";f.minutes.value="2";f.granularity.value="10";f.dispatchEvent(new Event("input",{bubbles:true}))})()`);
    await payee.sees("12.00 USDC");
    if (name === "Tutoría de cálculo") await payee.shot("app-nueva");
    await payee.click("Create link");
    await payee.sees("Waiting to be opened");
    return (await payee.run("location.pathname.split('/').pop()")) as string;
  }

  const first = await newSession("Tutoría de cálculo");
  await payee.sees("Disable link");
  await until("código QR", () => payee.run(`!!document.querySelector(".qr svg")`));
  await payee.shot("app-link");
  await payee.go("/app/");
  await payee.sees("Pending");
  await payee.shot("app-pendiente");

  await payer.go(`/r/${first}`);
  await payer.sees("No receipt yet");
  await payer.shot("recibo-pendiente");
  await payer.go(`/s/${first}`);
  await payer.sees("Most you set aside");
  await payer.sees("2.5%");
  await payer.shot("pagar-antes");
  await payer.click("Pay with fingerprint or face");
  await payer.sees("are needed", 150);
  await payer.shot("pagar-sin-saldo");
  await payer.click("Get test USDC");
  await payer.sees("Deposit 12.00 USDC", 180);
  await payer.shot("pagar-apartar");
  await payer.click("Deposit");
  await payer.sees("Start", 90);
  await payer.click("Start");
  await payer.sees("Running");
  step("el pagador aceptó, apartó 12 USDC y arrancó el reloj");
  await sleep(23_000);
  await payer.shot("pagar-corriendo");
  await payee.go(`/app/s/${first}`);
  await payee.sees("Running");
  await payee.shot("app-corriendo");
  await payee.click("Pause");
  await payer.sees("Paused by the payee", 20);
  await payer.shot("pagar-en-pausa");
  await payee.shot("app-en-pausa");
  await payee.click("Resume");
  await payer.sees("Running", 20);
  step("el cobrador pausó y reanudó; el pagador lo vio");
  await payer.click("End & settle");
  await payer.sees("Settled", 90);
  await payer.shot("pagar-terminado");
  await payer.click("View the receipt");
  await payer.sees("Payee received");
  await payer.shot("recibo");
  await payee.sees("Charged", 20);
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
  async function deposit(id: string, payer_ = payer, amount = "12.00") {
    const payer = payer_;
    await payer.go(`/s/${id}`);
    // Con la passkey ya guardada en este navegador el botón cambia de nombre.
    await until("botón para abrir la cuenta", () => payer.run(`(()=>{const b=[...document.querySelectorAll("button")]
      .find(e=>["Continue with my passkey","I have an account"].includes(e.textContent.trim())&&!e.disabled);
      if(!b)return false;b.click();return true})()`) as Promise<boolean>);
    const offer = await until("saldo", async () => {
      const screen = await payer.text();
      return screen.includes("are needed") ? "recargar" : screen.includes(`Deposit ${amount}`) && "listo";
    }, 90).catch(async (error) => {
      throw new Error(`${error.message}\n--- pantalla ---\n${await payer.text()}`);
    });
    if (offer === "recargar") await payer.click("Get test USDC");
    await payer.sees(`Deposit ${amount}`, 180);
    await payer.click("Deposit");
    await payer.sees("Start", 90);
  }

  const second = await newSession("Sala de coworking");
  await deposit(second);
  await payer.click("Start");
  await payer.sees("Running");
  await sleep(12_000);
  await payee.go(`/app/s/${second}`);
  await payee.click("Stop and charge");
  await payee.sees("Charged", 90);
  await payer.sees("Settled", 30);
  step("cortó el cobrador con la misma cuenta de pago; ambos vieron el final");

  const third = await newSession("Proyector");
  await deposit(third);
  await payer.sees("Recover my deposit");
  // Como si hubiera cerrado la pestaña: sin la llave de sesión, la passkey abre igual la salida.
  await payer.run("sessionStorage.clear()");
  await payer.go(`/s/${third}`);
  await payer.sees("this tab does not have it loaded");
  await payer.shot("pagar-otra-pestana");
  await payer.click("Continue with my passkey");
  await payer.sees("Recover my deposit", 90);
  await payer.click("Recover my deposit");
  // El cobrador detecta el pedido en la red y cierra: el depósito vuelve sin esperar la hora.
  await payer.sees("Refunded", 90);
  step("“Recover” firmó close_start y el depósito volvió completo");

  const fourth = await newSession("Consulta");
  await payee.click("Disable link");
  await payee.sees("Disabled", 20);
  await payer.go(`/s/${fourth}`);
  await payer.sees("This link is no longer active");
  await payer.shot("pagar-desactivado");
  await payer.go("/s/AAAAAAAAAAAAAAAAAAAAAA");
  await payer.sees("This link does not exist");
  await payer.shot("pagar-no-existe");
  step("link desactivado y link inexistente");

  await payee.go("/app/historial");
  await payee.sees("Download CSV");
  await payee.shot("app-historial");
  const csv = await payee.run(`fetch("/api/sessions.csv").then(r=>r.text())`) as string;
  assert.equal(csv.trim().split("\r\n").length, 5);
  await payee.go("/app/");
  await payee.sees("Finished");
  await payee.shot("app-inicio");
  await payee.click("Sign out").catch(() => payee.run(`document.querySelector(".cuenta button").click()`));
  await payee.sees("Welcome back!", 20);
  // Como Safari en iOS cuando no abre la passkey sin un toque directo: falla la primera vez.
  await payee.run(`(()=>{const real=navigator.credentials.get.bind(navigator.credentials);let first=true;
    navigator.credentials.get=(o)=>{if(first){first=false;return Promise.reject(new DOMException("blocked","NotAllowedError"))}return real(o)}})()`);
  await payee.click("Sign in with passkey");
  await payee.sees("Finish signing in");
  await payee.shot("app-entrar-segundo-toque");
  await payee.click("Finish signing in");
  await payee.sees("Tutoría de cálculo", 60);
  step("historial, CSV, salir y volver a entrar");

  // Otro dispositivo: otro navegador, perfil vacío, sin nada en localStorage ni IndexedDB.
  const [mine] = await payee.passkeys();
  const [theirs] = await payer.passkeys();
  const url64 = (text: string) => Buffer.from(text, "base64").toString("base64url");
  const other = await device(9335, "otro-perfil");

  const bare = await person("sin-passkey", other);
  await bare.go("/app/");
  await bare.click("Sign in with passkey");
  await bare.sees("No passkey was chosen", 60);
  step("dispositivo nuevo sin la passkey: no entra");

  const fresh = await person("cobrador-nuevo", other);
  await fresh.receive(mine);
  await fresh.go("/app/");
  await fresh.sees("Welcome back!");
  assert.equal(await fresh.run("localStorage.length"), 0);
  await fresh.click("Sign in with passkey");
  await fresh.sees("Tutoría de cálculo", 90);
  await fresh.shot("app-otro-dispositivo");
  step("cobrador en un perfil limpio: entra y ve sus cobros");

  // Quien paga, en otro perfil limpio, reconecta y además firma un depósito.
  const fifth = await newSession("Asesoría");
  const payerNew = await person("pagador-nuevo", other);
  await payerNew.receive(theirs);
  await payerNew.go(`/s/${fifth}`);
  await deposit(fifth, payerNew);
  step("pagador en un perfil limpio: reconecta y firma el depósito");
  await payerNew.click("Start");
  await payerNew.sees("Running");
  await payerNew.click("End & settle");
  await payerNew.sees("Refunded", 90);

  // Un servidor mentiroso: entrega el registro de la cuenta del cobrador para la passkey del pagador.
  const record = await (await fetch(`${BASE}/api/wallets/lookup`, { method: "POST",
    headers: { origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({ credentialId: url64(mine.credentialId) }) })).json();
  assert.ok(record.contractId);
  const thief = await person("impostor", other);
  await thief.receive(theirs);
  await thief.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `{const real=window.fetch;window.fetch=(u,o)=>
    String(u).endsWith("/api/wallets/lookup")?Promise.resolve(new Response(${JSON.stringify(JSON.stringify({
      ...record, birthConstructorArgsHash: "00".repeat(32), isPrimary: true }))},{headers:{"content-type":"application/json"}}))
    :real(u,o)}` });
  await thief.go("/app/");
  await thief.click("Sign in with passkey");
  await thief.sees("We could not verify", 90);
  assert.equal(await thief.run("localStorage.length"), 0);
  step("con el registro de otra cuenta no entra, ni aunque el servidor lo marque como aprobado");

  // Varial: primero sin la extensión, después con una cuenta que no puede recibir USDC.
  const none = await person("sin-freighter");
  await none.go("/app/");
  await none.click("Sign in with Varial");
  await none.sees("Varial not found", 20);

  const bareKey = Keypair.random();
  assert.ok((await fetch(`https://friendbot.stellar.org/?addr=${bareKey.publicKey()}`)).ok);
  const untrusted = await person("freighter-sin-usdc");
  await untrusted.freighter(bareKey);
  await untrusted.go("/app/");
  await untrusted.click("Sign in with Varial");
  await untrusted.sees("Create your first session", 30);
  await untrusted.go("/app/nueva");
  await untrusted.sees("New session");
  await untrusted.run(`(()=>{const f=document.querySelector("form");f.name.value="Prueba";f.rate.value="360";
    f.minutes.value="2";f.granularity.value="10"})()`);
  await untrusted.click("Create link");
  await untrusted.sees("can receive USDC", 30);
  await untrusted.shot("app-nueva-error");
  step("Varial: sin extensión avisa; una cuenta sin USDC activado no puede crear sesiones");

  const gPayee = await person("cobrador-freighter");
  await gPayee.freighter(gKey);
  await gPayee.go("/app/");
  await gPayee.shot("app-entrar-freighter");
  await gPayee.click("Sign in with Varial");
  await gPayee.sees("Create your first session", 30);
  const sixth = await newSession("Clase de inglés", gPayee);
  await deposit(sixth);
  await payer.click("Start");
  await payer.sees("Running");
  await sleep(12_000);
  await gPayee.go(`/app/s/${sixth}`);
  await gPayee.click("Stop and charge");
  await gPayee.sees("Charged", 90);
  const paid = await (await fetch(`${BASE}/api/public/sessions/${sixth}`)).json();
  assert.equal(paid.payee, gKey.publicKey());
  assert.equal(await units(gKey.publicKey()), BigInt(paid.net));
  step(`cobrador con Varial: cobró ${paid.net} en su cuenta G · tx ${paid.tx}`);

  // Quien paga con Varial: cuenta G nueva, sin XLM ni trustline; la prepara el botón de saldo.
  const payerKey = Keypair.random();
  const gPayer = await person("pagador-freighter");
  await gPayer.freighter(payerKey);
  const seventh = await newSession("Clase de guitarra", gPayee);
  await gPayer.go(`/s/${seventh}`);
  await gPayer.click("Pay with Varial");
  await gPayer.sees("are needed", 60);
  await gPayer.shot("pagar-freighter");
  await gPayer.click("Get test USDC");
  await gPayer.sees("Deposit 12.00", 180);
  const funded = await units(payerKey.publicKey());
  const before = await units(gKey.publicKey());
  assert.deepEqual(gPayer.signatures, ["SUBMIT_TRANSACTION"]);
  await gPayer.click("Deposit");
  await gPayer.sees("Start", 90);
  await gPayer.click("Start");
  await gPayer.sees("Running");
  await sleep(22_000);
  await gPayer.click("End & settle");
  await gPayer.sees("Settled", 90);
  const g = await (await fetch(`${BASE}/api/public/sessions/${seventh}`)).json();
  // Una sola firma de autorización en toda la sesión: la del depósito.
  assert.deepEqual(gPayer.signatures, ["SUBMIT_TRANSACTION", "SUBMIT_AUTH_ENTRY"]);
  assert.ok(BigInt(g.total) > 0n);
  assert.equal(await units(payerKey.publicKey()), funded - BigInt(g.total));
  assert.equal(await units(gKey.publicKey()), before + BigInt(g.net));
  step(`pagador con Varial (G): 1 firma, cobrado ${g.total}, devuelto ${g.returned} · tx ${g.tx}`);

  const eighth = await newSession("Sala de ensayo", gPayee);
  await gPayer.go(`/s/${eighth}`);
  await gPayer.click("Pay with Varial");
  // Le quedan 10 de la sesión anterior: hay que recargar.
  await gPayer.sees("are needed", 90);
  await gPayer.click("Get test USDC");
  await gPayer.sees("Deposit 12.00", 180);
  const held = await units(payerKey.publicKey());
  await gPayer.click("Deposit");
  await gPayer.sees("Recover my deposit", 90);
  await gPayer.run("sessionStorage.clear()");
  await gPayer.go(`/s/${eighth}`);
  await gPayer.click("Continue with Varial");
  await gPayer.sees("Recover my deposit", 90);
  await gPayer.click("Recover my deposit");
  await gPayer.sees("Refunded", 90);
  assert.equal(await units(payerKey.publicKey()), held);
  step("pagador con Varial: “Recover” devolvió el depósito completo a la cuenta G");

  // Integrador: entra al panel, crea proyecto, webhook y llave, y cobra una sesión por la API.
  const dev = await person("integrador");
  await dev.freighter(gKey);
  await dev.go("/dashboard/");
  await dev.sees("Sign in to the dashboard", 20);
  await dev.click("Sign in with Varial");
  await dev.sees("You have no projects yet", 30);
  await dev.shot("panel-vacio");
  await dev.run(`(()=>{const f=document.querySelector("form");f.name.value="Coworking";f.requestSubmit()})()`);
  await dev.sees("Set up your integration", 30);
  await dev.shot("panel-resumen");
  await dev.click("Webhooks");
  await dev.shot("panel-proyecto-vacio");
  await dev.run(`(()=>{const f=document.querySelector('[aria-label="Webhook"] form');
    f.url.value=${JSON.stringify(hookUrl)};f.requestSubmit()})()`);
  await dev.sees("Signing secret");
  const secret = await dev.run(`document.querySelector('[aria-label="Webhook"] .secreto').textContent`) as string;
  await dev.click("API keys");
  await dev.sees("No keys");
  await dev.click("Create key");
  await dev.sees("Your new key");
  const key = await dev.run(`document.querySelector('[aria-label="API keys"] .secreto').textContent`) as string;
  assert.match(secret, /^whsec_/);
  assert.match(key, /^tm_test_/);
  await dev.shot("panel-llaves");
  await dev.click("Quickstart");
  await dev.sees("Create a session");
  await dev.shot("panel-guia");
  step("panel: entrada desde /dashboard, proyecto, webhook y llave");

  const v1 = async (path: string, body?: object) => {
    const response = await fetch(`${BASE}/api/v1${path}`, {
      method: body ? "POST" : "GET", headers: { authorization: `Bearer ${key}` }, body: body && JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() as any };
  };
  const made = await v1("/sessions", { name: "Sala por API", rate: "360", minutes: 2, granularitySec: 10 });
  assert.equal(made.status, 201);
  await deposit(made.data.id);
  await payer.click("Start");
  await payer.sees("Running");
  await sleep(12_000);
  assert.equal((await v1(`/sessions/${made.data.id}/pause`, {})).data.state, "paused");
  await payer.sees("Paused by the payee", 20);
  assert.equal((await v1(`/sessions/${made.data.id}/resume`, {})).data.state, "running");
  const closed = await v1(`/sessions/${made.data.id}/close`, {});
  assert.equal(closed.data.state, "settled");
  step(`API: crear, pausar, reanudar y cortar · cobrado ${closed.data.total} · tx ${closed.data.tx}`);

  await until("aviso de cobro y reintento", async () => {
    const delivered = hooks.filter((h) => h.answered === 200).map((h) => JSON.parse(h.body));
    const retried = delivered.some((e) => e.id === JSON.parse(hooks[0].body).id);
    return retried && delivered.some((e) => e.type === "session.settled");
  }, 90);
  for (const hook of hooks) {
    const [, t, mac] = /^t=(\d+),v1=(\w+)$/.exec(hook.headers["time-meter-signature"])!;
    assert.equal(mac, createHmac("sha256", secret).update(`${t}.${hook.body}`).digest("hex"));
  }
  const types = [...new Set(hooks.map((h) => JSON.parse(h.body).type))];
  step(`webhooks: ${hooks.length} envíos firmados, el que falló se reintentó · ${types.join(", ")}`);

  await dev.click("Sessions");
  await dev.sees("Sala por API", 20);
  await dev.sees("Charged", 20);
  await dev.shot("panel-proyecto");
  await dev.click("Webhooks");
  await dev.sees("Delivered (200)", 20);
  await dev.click("Overview");
  await dev.sees("0.975 USDC", 20);
  // El ejemplo del agente, tal cual lo corre una persona, y el servidor MCP ya compilado.
  const env = { ...process.env, MARIA_API_URL: BASE, MARIA_API_KEY: key, RUN_SECONDS: "12" };
  const agent = spawn(process.execPath, ["examples/agent-meter/agent.ts"], { cwd: root, env });
  let printed = "";
  agent.stdout.on("data", (d) => (printed += d));
  agent.stderr.on("data", (d) => (printed += d));
  const agentId = await until("el agente imprime el link", async () => /\/s\/([A-Za-z0-9_-]{22})/.exec(printed)?.[1], 60);
  await deposit(agentId, payer, "3.00");
  await payer.click("Start");
  await until("recibo del agente", async () => printed.includes("stellar.expert"), 120);
  assert.match(printed, /Receipt \(settled\)/);
  step("el ejemplo agent-meter cobró y liquidó contra la API");

  const mcp = spawn(process.execPath, ["packages/mcp/dist/index.js"], { cwd: root, env });
  let answers = "";
  mcp.stdout.on("data", (d) => (answers += d));
  const rpc = async (id: number, method: string, params: object) => {
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return until(`MCP ${method}`, async () => answers.split("\n").filter((l) => l.endsWith("}")).map((l) => JSON.parse(l)).find((m) => m.id === id), 60);
  };
  await rpc(1, "initialize", { protocolVersion: "2025-06-18" });
  const viaMcp = async (id: number, name: string, args: object) => {
    const { result } = await rpc(id, "tools/call", { name, arguments: args }) as any;
    assert.equal(result.isError, false, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const created = await viaMcp(2, "create_session", { name: "Via MCP", rate: "6.00", minutes: 1 });
  assert.equal((await viaMcp(3, "get_session", { session_id: created.id })).state, "created");
  assert.ok((await viaMcp(4, "list_sessions", {})).data.length > 1);
  assert.equal((await viaMcp(5, "stop_and_settle", { session_id: created.id })).state, "expired");
  mcp.kill();
  step("el servidor MCP creó, leyó, listó y cerró contra la API real");

  await dev.click("API keys");
  await dev.run("window.confirm=()=>true");
  await dev.click("Revoke");
  await dev.sees("Revoked", 20);
  assert.equal((await v1("/sessions")).status, 401);
  await dev.click("Admin").catch(() => dev.go("/dashboard/admin"));
  await dev.go("/dashboard/admin");
  await dev.sees("Last 30 days", 20);
  await dev.sees("API");
  await dev.shot("panel-admin");
  await payee.go("/dashboard/admin");
  await payee.sees("only for the Maria team", 20);
  await payee.shot("panel-admin-sin-permiso");
  await dev.go("/dashboard/");
  await dev.sees("Paid to", 20);
  await dev.shot("panel-proyectos");
  step("llave revocada deja de servir; administración solo para la cuenta configurada");

  // Esperados: el 404 del link inexistente,
  // También el 402 de cada latido: así pide MPP la firma.
  const unexpected = errors.filter((e) => !(e.startsWith("freighter-sin-usdc") && e.includes("409")) &&
    !(e.startsWith("integrador") && e.includes("401")) && !(e.includes("403") && e.includes("/api/admin")) &&
    !(e.includes("402") && e.includes("/heartbeat")) &&
    !(e.includes("404") && (e.includes("AAAAAAAAAAAAAAAAAAAAAA") || e.includes("/ruta-que-no-existe"))));
  console.log(`errores de consola: ${unexpected.length}`);
  for (const error of unexpected) console.log(" -", error);
  sockets.forEach((socket) => socket.close());
} catch (error) {
  console.error("FALLÓ:", error);
  console.log("errores de consola:", errors);
  process.exitCode = 1;
} finally {
  console.log("--- servidor ---\n" + serverLog.split("\n").filter((l) => !/Warning|trace-warnings/.test(l)).slice(-15).join("\n"));
  browsers.forEach((browser) => browser.kill());
  receiver.close();
  server.kill();
  await sleep(1000);
  rmSync(temp, { recursive: true, force: true });
}
