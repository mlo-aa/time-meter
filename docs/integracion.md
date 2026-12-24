# Guía de integración: cobrar por tiempo en tu proyecto

Al final tenés una página local que abre un canal con passkey, corre el reloj y liquida en
**Stellar Testnet**. No uses esto en mainnet: el contrato de canal no está auditado.

Necesitás Node 22.23.4 o más nuevo y un navegador con passkeys.

## 1. Proyecto e instalación

En el repositorio de Time Meter, `npm run pack` deja los paquetes en `release/`. Copiá esa
carpeta a tu proyecto nuevo.

```bash
npm init -y && npm pkg set type=module
```

```bash
npm install --ignore-scripts --legacy-peer-deps ./release/stellar-mpp-0.7.1-main.59a6c8d.tgz ./release/time-meter-protocol-0.1.0.tgz ./release/time-meter-server-0.1.0.tgz ./release/time-meter-client-0.1.0.tgz @stellar/stellar-sdk@17.5.0 mppx@0.13.4 smart-account-kit@0.11.1 viem@2.58.15
```

```bash
npm install --ignore-scripts --legacy-peer-deps -D esbuild@0.28.2
```

`--legacy-peer-deps` es necesario hoy: `mppx` 0.13 y `viem` piden versiones incompatibles
entre sí como dependencias opcionales. Por eso `viem` va escrito a mano.

El primer tarball es `@stellar/mpp` compilado desde el repositorio oficial (commit `59a6c8d`):
la versión publicada en npm todavía no funciona con `stellar-sdk` 17.

## 2. Cuenta del cobrador

Crea una cuenta de Testnet con trustline de USDC y guarda su llave en `.env`.
**No subás `.env` a git.**

Archivo `setup.mjs`:

```js
import { writeFileSync } from "node:fs";
import { BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { USDC } from "@time-meter/protocol";

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const payee = Keypair.random();
const funded = await fetch(`https://friendbot.stellar.org/?addr=${payee.publicKey()}`);
if (!funded.ok) throw new Error(`Friendbot respondió ${funded.status}`);

const tx = new TransactionBuilder(await server.getAccount(payee.publicKey()), {
  fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
}).addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(60).build();
tx.sign(payee);
const sent = await server.sendTransaction(tx);
await server.pollTransaction(sent.hash, { attempts: 30 });

// "wx": nunca pisa un .env que ya exista.
writeFileSync(".env", `PAYEE_SECRET=${payee.secret()}\n`, { flag: "wx", mode: 0o600 });
writeFileSync(".gitignore", ".env\ntime-meter.json\nnode_modules/\n", { flag: "a" });
console.log("Cobrador:", payee.publicKey());
```

## 3. Servidor

Archivo `server.mjs`:

```js
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Keypair } from "@stellar/stellar-sdk";
import { createMeter, fileStore, toNodeHandler } from "@time-meter/server";

const payee = Keypair.fromSecret(process.env.PAYEE_SECRET);
const meter = createMeter({
  baseUrl: "http://localhost:3000/time",
  payee,
  store: fileStore("time-meter.json"),
  // Aquí cortás o devolvés tu servicio.
  onStateChange: (s) => console.log(s.sessionId, s.state, s.pauseReason ?? ""),
});
await meter.start();
const time = toNodeHandler(meter.handle);

// El relayer público de SDF no admite llamadas desde el navegador (CORS).
const RELAYER = "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev";
const files = { "/": ["index.html", "text/html; charset=utf-8"], "/app.js": ["app.js", "text/javascript"] };

createServer(async (req, res) => {
  if (req.url.startsWith("/time/")) return time(req, res);

  // En tu proyecto, protegé esta ruta con tu propia autenticación.
  if (req.method === "POST" && req.url === "/api/session") {
    const session = await meter.createSession({
      payee: payee.publicKey(),
      ratePerHour: "360.00", // 1 USDC cada 10 s, para probar rápido
      granularitySec: 10,
      maxDurationSec: 60,
    });
    return res.end(JSON.stringify({ ...session, payee: payee.publicKey() }));
  }

  if (req.method === "POST" && req.url === "/relayer") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 32_000) return res.writeHead(413).end();
    }
    const reply = await fetch(RELAYER, { method: "POST", headers: { "content-type": "application/json" }, body });
    return res.writeHead(reply.status, { "content-type": "application/json" }).end(await reply.text());
  }

  const file = files[req.url];
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": file[1] }).end(readFileSync(file[0]));
}).listen(3000, () => console.log("http://localhost:3000"));
```

## 4. Navegador

Archivo `client.js`:

```js
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { createClient, smartAccountWallet } from "@time-meter/client";

const kit = new SmartAccountKit({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${location.origin}/relayer`,
  storage: new MemoryStorage(), // la wallet se olvida al recargar; en tu app, persistila
  rpId: location.hostname,
  allowedOrigins: [location.origin],
});

const $ = (id) => document.getElementById(id);
const say = (text) => ($("out").textContent += `${text}\n`);
let run;

$("wallet").onclick = async () => {
  const made = await kit.createWallet("Mi proyecto", "pagador", { autoSubmit: true });
  if (!made.submitResult?.success) return say("No se pudo crear la wallet");
  say(`Wallet: ${made.contractId}\nFondeala con: node fondear.mjs ${made.contractId}`);
};

$("start").onclick = async () => {
  const { url, payee } = await (await fetch("/api/session", { method: "POST" })).json();
  const client = createClient({
    wallet: smartAccountWallet(kit),
    storage: sessionStorage,
    expectedPayee: payee,
    maxRatePerHour: "360.00",
    onUpdate: (s) => say(`${s.state}: ${s.signedIntervals} intervalos firmados`),
    onError: (error) => say(String(error)),
  });
  run = await client.join(url); // pide la passkey una vez
  await run.start();
};

$("stop").onclick = async () => {
  const end = await run.stop();
  say(`Fin: ${end.state}\nhttps://stellar.expert/explorer/testnet/tx/${end.settlementTx}`);
};
```

Archivo `index.html`:

```html
<!doctype html>
<html lang="es">
<meta charset="utf-8">
<button id="wallet">Crear wallet</button>
<button id="start">Empezar</button>
<button id="stop">Terminar</button>
<pre id="out"></pre>
<script type="module" src="/app.js"></script>
</html>
```

## 5. USDC de prueba para el pagador

Archivo `fondear.mjs`:

```js
import {
  Address, Asset, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc,
} from "@stellar/stellar-sdk";
import { USDC, USDC_CONTRACT } from "@time-meter/protocol";

const wallet = process.argv[2];
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const temp = Keypair.random();
const funded = await fetch(`https://friendbot.stellar.org/?addr=${temp.publicKey()}`);
if (!funded.ok) throw new Error(`Friendbot respondió ${funded.status}`);

async function submit(operation, soroban = false) {
  let tx = new TransactionBuilder(await server.getAccount(temp.publicKey()), {
    fee: "10000", networkPassphrase: Networks.TESTNET,
  }).addOperation(operation).setTimeout(60).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(temp);
  const sent = await server.sendTransaction(tx);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`Transacción ${done.status}`);
}

await submit(Operation.changeTrust({ asset: USDC }));
await submit(Operation.pathPaymentStrictReceive({
  sendAsset: Asset.native(), sendMax: "500", destination: temp.publicKey(), destAsset: USDC, destAmount: "10",
}));
await submit(new Contract(USDC_CONTRACT).call(
  "transfer", new Address(temp.publicKey()).toScVal(), new Address(wallet).toScVal(),
  nativeToScVal(100_000_000n, { type: "i128" }),
), true);
console.log("Listo: 10 USDC de prueba en", wallet);
```

## 6. Correr

```bash
node setup.mjs
```

```bash
npx esbuild client.js --bundle --format=esm --outfile=app.js
```

```bash
node --env-file=.env server.mjs
```

Abrí `http://localhost:3000`, tocá **Crear wallet**, corré en otra terminal el
`node fondear.mjs C…` que aparece, tocá **Empezar** y, unos 25 s después, **Terminar**.

## Con React: `<TimeMeter />`

En vez de armar los botones de la sección 4, instalá también
`./release/time-meter-react-0.1.0.tgz` junto con `react` y usá el componente:

```jsx
import { createClient, smartAccountWallet, testnetSubmit } from "@time-meter/client";
import { TimeMeter } from "@time-meter/react";

// Creá el cliente UNA vez (fuera del componente o con useMemo), no en cada render.
const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });

<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} onEnd={(s) => console.log(s.state)} />
```

Muestra tarifa, tiempo y total, con empezar, pausar y terminar. Si la sesión quedó sin iniciar o
en pausa, o el cobrador no responde, ofrece **Recuperar mi depósito**.

## Si el cobrador no cierra

El pagador recupera su depósito con la passkey, sin el servidor:

```js
import { testnetSubmit } from "@time-meter/client";

await client.startRefund(channel, testnetSubmit()); // esperá refundWaitingPeriod ledgers
await client.refund(channel, testnetSubmit());
```

## Antes de usarlo en serio

- **Comisiones:** `testnetSubmit` y los scripts de arriba pagan con cuentas de Friendbot, que
  **solo existe en Testnet**. En producción hace falta otro pagador de comisiones.
- **HTTPS:** las passkeys lo exigen fuera de `localhost`.
- **Persistencia:** `fileStore` sirve para un solo proceso. Con varias instancias o funciones
  serverless, pasá un `store` con `update()` atómico.
- **Llave del cobrador:** el servidor la necesita para cerrar. Guardala como secreto.
- **Relayer y sesiones:** poné autenticación y límite de uso a `/relayer` y `/api/session`.
