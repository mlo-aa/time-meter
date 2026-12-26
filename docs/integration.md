# Integration guide: charge by time in your project

This is path B, the **self-hosted SDK**. At the end you have a local page that opens a channel with a
passkey, runs the clock and settles on **Stellar Testnet**. Do not use it on mainnet: the channel
contract is not audited. (Path A, the hosted REST API, is in the [README](../README.md).)

You need Node 22.23.4 or newer and a browser with passkeys.

## 1. Project and install

In the Time Meter repository, `npm run pack` puts the packages in `release/`. Copy that folder into
your new project.

```bash
npm init -y && npm pkg set type=module
```

```bash
npm install --ignore-scripts --legacy-peer-deps ./release/stellar-mpp-0.7.1-main.59a6c8d.tgz ./release/time-meter-protocol-0.1.0.tgz ./release/time-meter-server-0.1.0.tgz ./release/time-meter-client-0.1.0.tgz @stellar/stellar-sdk@17.5.0 mppx@0.13.4 smart-account-kit@0.11.1 viem@2.58.15
```

```bash
npm install --ignore-scripts --legacy-peer-deps -D esbuild@0.28.2
```

`--legacy-peer-deps` is needed today: `mppx` 0.13 and `viem` ask for optional dependency versions that
conflict. That is why `viem` is listed by hand.

The first tarball is `@stellar/mpp` built from the official repository (commit `59a6c8d`): the version
published on npm does not work with `stellar-sdk` 17 yet.

## 2. Payee account

Creates a Testnet account with a USDC trustline and stores its key in `.env`.
**Do not commit `.env`.**

File `setup.mjs`:

```js
import { writeFileSync } from "node:fs";
import { BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { USDC } from "@maria-protocol/protocol";

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const payee = Keypair.random();
const funded = await fetch(`https://friendbot.stellar.org/?addr=${payee.publicKey()}`);
if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}`);

const tx = new TransactionBuilder(await server.getAccount(payee.publicKey()), {
  fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
}).addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(60).build();
tx.sign(payee);
const sent = await server.sendTransaction(tx);
await server.pollTransaction(sent.hash, { attempts: 30 });

// "wx": never overwrites an existing .env.
writeFileSync(".env", `PAYEE_SECRET=${payee.secret()}\n`, { flag: "wx", mode: 0o600 });
writeFileSync(".gitignore", ".env\ntime-meter.json\nnode_modules/\n", { flag: "a" });
console.log("Payee:", payee.publicKey());
```

## 3. Server

File `server.mjs`:

```js
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Keypair } from "@stellar/stellar-sdk";
import { createMeter, createRelayerProxy, fileStore, toNodeHandler } from "@maria-protocol/server";

const payee = Keypair.fromSecret(process.env.PAYEE_SECRET);
const meter = createMeter({
  baseUrl: "http://localhost:3000/time",
  payee,
  store: fileStore("time-meter.json"),
  // Turn your service on or off here.
  onStateChange: (s) => console.log(s.sessionId, s.state, s.pauseReason ?? ""),
});
await meter.start();
const time = toNodeHandler(meter.handle);

// The public SDF relayer rejects browser calls (CORS): proxy it.
const relayer = toNodeHandler(createRelayerProxy());
const files = { "/": ["index.html", "text/html; charset=utf-8"], "/app.js": ["app.js", "text/javascript"] };

createServer(async (req, res) => {
  if (req.url.startsWith("/time/")) return time(req, res);

  // In your project, protect this route with your own authentication.
  if (req.method === "POST" && req.url === "/api/session") {
    const session = await meter.createSession({
      payee: payee.publicKey(),
      ratePerHour: "360.00", // 1 USDC every 10 s, to try it quickly
      granularitySec: 10,
      maxDurationSec: 60,
    });
    return res.end(JSON.stringify({ ...session, payee: payee.publicKey() }));
  }

  // In your project, add authentication and a rate limit in front.
  if (req.url === "/relayer") return relayer(req, res);

  const file = files[req.url];
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": file[1] }).end(readFileSync(file[0]));
}).listen(3000, () => console.log("http://localhost:3000"));
```

`createRelayerProxy({ url?, maxBytes? })` returns a `Request → Response` handler: it only accepts
`POST`, caps the body at 32,000 bytes and answers 502 if the relayer is down. It has no
authentication or rate limit of its own.

## 4. Browser

File `client.js`:

```js
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { createClient, smartAccountWallet } from "@maria-protocol/client";

const kit = new SmartAccountKit({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${location.origin}/relayer`,
  storage: new MemoryStorage(), // the wallet is forgotten on reload; persist it in your app
  rpId: location.hostname,
  allowedOrigins: [location.origin],
});

const $ = (id) => document.getElementById(id);
const say = (text) => ($("out").textContent += `${text}\n`);
let run;

$("wallet").onclick = async () => {
  const made = await kit.createWallet("My project", "payer", { autoSubmit: true });
  if (!made.submitResult?.success) return say("Could not create the wallet");
  say(`Wallet: ${made.contractId}\nFund it with: node fund.mjs ${made.contractId}`);
};

$("start").onclick = async () => {
  const { url, payee } = await (await fetch("/api/session", { method: "POST" })).json();
  const client = createClient({
    wallet: smartAccountWallet(kit),
    storage: sessionStorage,
    expectedPayee: payee,
    maxRatePerHour: "360.00",
    onUpdate: (s) => say(`${s.state}: ${s.signedIntervals} signed intervals`),
    onError: (error) => say(String(error)),
  });
  run = await client.join(url); // asks for the passkey once
  await run.start();
};

$("stop").onclick = async () => {
  const end = await run.stop();
  say(`Done: ${end.state}\nhttps://stellar.expert/explorer/testnet/tx/${end.settlementTx}`);
};
```

File `index.html`:

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<button id="wallet">Create wallet</button>
<button id="start">Start</button>
<button id="stop">Stop</button>
<pre id="out"></pre>
<script type="module" src="/app.js"></script>
</html>
```

## 5. Test USDC for the payer

File `fund.mjs`:

```js
import {
  Address, Asset, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc,
} from "@stellar/stellar-sdk";
import { USDC, USDC_CONTRACT } from "@maria-protocol/protocol";

const wallet = process.argv[2];
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const temp = Keypair.random();
const funded = await fetch(`https://friendbot.stellar.org/?addr=${temp.publicKey()}`);
if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}`);

async function submit(operation, soroban = false) {
  let tx = new TransactionBuilder(await server.getAccount(temp.publicKey()), {
    fee: "10000", networkPassphrase: Networks.TESTNET,
  }).addOperation(operation).setTimeout(60).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(temp);
  const sent = await server.sendTransaction(tx);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`Transaction ${done.status}`);
}

await submit(Operation.changeTrust({ asset: USDC }));
await submit(Operation.pathPaymentStrictReceive({
  sendAsset: Asset.native(), sendMax: "500", destination: temp.publicKey(), destAsset: USDC, destAmount: "10",
}));
await submit(new Contract(USDC_CONTRACT).call(
  "transfer", new Address(temp.publicKey()).toScVal(), new Address(wallet).toScVal(),
  nativeToScVal(100_000_000n, { type: "i128" }),
), true);
console.log("Done: 10 test USDC in", wallet);
```

## 6. Run

```bash
node setup.mjs
```

```bash
npx esbuild client.js --bundle --format=esm --outfile=app.js
```

```bash
node --env-file=.env server.mjs
```

Open `http://localhost:3000`, click **Create wallet**, run the printed `node fund.mjs C…` in another
terminal, click **Start** and, about 25 s later, **Stop**.

## With React: `<TimeMeter />`

Instead of building the buttons from section 4, also install
`./release/time-meter-react-0.1.0.tgz` with `react` and use the component:

```jsx
import { createClient, smartAccountWallet, testnetSubmit } from "@maria-protocol/client";
import { TimeMeter } from "@maria-protocol/react";

// Create the client ONCE (outside the component or with useMemo), not on every render.
const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });

<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} onEnd={(s) => console.log(s.state)} />
```

It shows rate, time and total, with start, pause and stop. If the session was never started, is paused,
or the payee stops responding, it offers **Recover my deposit**.

## If the payee never closes

The payer recovers the deposit with the passkey, without your server:

```js
import { testnetSubmit } from "@maria-protocol/client";

await client.startRefund(channel, testnetSubmit()); // wait refundWaitingPeriod ledgers
await client.refund(channel, testnetSubmit());
```

## Before using it for real

- **Fees:** `testnetSubmit` and the scripts above pay with Friendbot accounts, which **only exist on
  Testnet**. Production needs another fee payer.
- **HTTPS:** passkeys require it outside `localhost`.
- **Persistence:** `fileStore` works for a single process. With several instances or serverless
  functions, pass a `store` with an atomic `update()`.
- **Payee key:** the server needs it to close. Keep it as a secret.
- **Relayer and sessions:** add authentication and rate limits to `/relayer` and `/api/session`.
