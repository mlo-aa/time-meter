// Recorre el flujo completo contra una página desplegada, con passkey simulada.
//   npm run smoke -- https://mi-pagina.vercel.app
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { createClient, smartAccountWallet } from "../packages/client/src/index.ts";
import { PASSPHRASE, RPC_URL } from "../packages/protocol/src/index.ts";
import { fundWallet, usdcOf } from "../web/testnet.ts";
import { softPasskey } from "./soft-passkey.ts";

const site = new URL(process.argv[2]);

async function main() {
  const kit = new SmartAccountKit({
    rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
    accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
    relayerUrl: `${site.origin}/time/relayer`,
    storage: new MemoryStorage(), rpId: site.hostname, allowedOrigins: [site.origin],
    webAuthn: softPasskey(site.hostname, site.origin) as never,
  });
  const made = await kit.createWallet("time-meter", "smoke", { autoSubmit: true });
  assert.ok(made.submitResult?.success, JSON.stringify(made.submitResult));
  console.log("wallet", made.contractId);
  await fundWallet(made.contractId, 10);

  const { url, payee } = await (await fetch(`${site.origin}/time/demo`, { method: "POST" })).json();
  const client = createClient({ wallet: smartAccountWallet(kit), expectedPayee: payee });
  const run = await client.join(url);
  console.log("canal", run.channel);
  await run.start();
  for (let i = 0; i < 120 && run.session.signedIntervals < 2; i++) await sleep(500);
  const end = await run.stop();
  assert.equal(end.state, "settled");
  console.log("liquidada", end.settlementTx);
  assert.equal(await usdcOf(made.contractId), 8);
  console.log("OK: wallet 8 USDC, 2 latidos cobrados");
}

main().then(() => process.exit(0), (error) => {
  console.error("FALLÓ:", error);
  process.exit(1);
});
