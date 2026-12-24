// Punta a punta en Testnet: SDK de servidor y cliente reales, por HTTP, con smart wallet.
// Intervalos de 10 s a 360 USDC/h (1 USDC por intervalo) para que dure poco.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  Account, Address, Asset, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { createMeter, fileStore, toNodeHandler, type Meter } from "../packages/server/src/index.ts";
import { createClient, smartAccountWallet, testnetSubmit, type Run } from "../packages/client/src/index.ts";
import { PASSPHRASE, RPC_URL, USDC, USDC_CONTRACT } from "../packages/protocol/src/index.ts";
import { softPasskey } from "./soft-passkey.ts";

const server = new rpc.Server(RPC_URL);
const log = (msg: string) => console.log(msg);
const usdcOf = async (address: string) => {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
    fee: BASE_FEE, networkPassphrase: PASSPHRASE,
  }).addOperation(new Contract(USDC_CONTRACT).call("balance", new Address(address).toScVal()))
    .setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  assert.ok(rpc.Api.isSimulationSuccess(sim));
  return Number(scValToNative(sim.result!.retval) as bigint) / 1e7;
};

async function submit(source: Keypair, op: xdr.Operation, soroban = false) {
  let tx = new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: "1000", networkPassphrase: PASSPHRASE,
  }).addOperation(op).setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  assert.equal(sent.status, "PENDING");
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  assert.equal(done.status, "SUCCESS");
  return sent.hash;
}

async function until(label: string, check: () => boolean | Promise<boolean>, seconds = 90) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await check()) return;
    await sleep(500);
  }
  throw new Error(`Tiempo agotado esperando: ${label}`);
}

async function main() {
  const payee = Keypair.random();
  const operator = Keypair.random();
  for (const kp of [payee, operator]) {
    assert.ok((await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`)).ok);
  }
  await submit(payee, Operation.changeTrust({ asset: USDC }));
  await submit(operator, Operation.changeTrust({ asset: USDC }));
  await submit(operator, Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: "100", destination: operator.publicKey(),
    destAsset: USDC, destAmount: "15",
  }));

  const kit = new SmartAccountKit({
    rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
    accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
    relayerUrl: "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev",
    storage: new MemoryStorage(), rpId: "localhost", allowedOrigins: ["http://localhost"],
    webAuthn: softPasskey("localhost", "http://localhost") as never,
  });
  const created = await kit.createWallet("time-meter", "e2e", { autoSubmit: true });
  assert.ok(created.submitResult?.success);
  const wallet = created.contractId;
  await submit(operator, new Contract(USDC_CONTRACT).call(
    "transfer", new Address(operator.publicKey()).toScVal(), new Address(wallet).toScVal(),
    nativeToScVal(10_0000000n, { type: "i128" }),
  ), true);
  log(`Wallet ${wallet} con 10 USDC; cobrador ${payee.publicKey()}`);

  // Servidor HTTP real, con almacén en disco para poder reiniciarlo.
  const storePath = join(mkdtempSync(join(tmpdir(), "time-meter-")), "store.json");
  let meter: Meter;
  const http = createServer((req, res) => void toNodeHandler(meter.handle)(req, res));
  await new Promise<void>((resolve) => http.listen(0, resolve));
  const baseUrl = `http://localhost:${(http.address() as AddressInfo).port}/time`;
  const boot = async (abandonSec: number) => {
    meter = createMeter({
      baseUrl, payee, store: fileStore(storePath), abandonSec, graceSec: 10,
      refundWaitingPeriod: 12, chainCheckSec: 5,
      onError: (error) => console.error("servidor:", error),
    });
    await meter.start();
  };
  await boot(300);

  const open = async (): Promise<{ id: string; run: Run; client: ReturnType<typeof createClient> }> => {
    const session = await meter.createSession({
      payee: payee.publicKey(), ratePerHour: "360.00", granularitySec: 10, maxDurationSec: 60,
    });
    const client = createClient({
      wallet: smartAccountWallet(kit), expectedPayee: payee.publicKey(),
      onError: (error) => console.error("cliente:", String(error)),
    });
    return { id: session.id, client, run: await client.join(session.url) };
  };
  const results: Record<string, unknown> = {};

  log("\nA. Normal: dos intervalos y terminar (dos veces)");
  const a = await open();
  await a.run.start();
  await until("dos latidos", () => a.run.session.signedIntervals >= 2);
  const [first, second] = await Promise.all([a.run.stop(), a.run.stop()]);
  assert.equal(first, second);
  assert.equal(first.state, "settled");
  assert.equal(await usdcOf(payee.publicKey()), 2);
  assert.equal(await usdcOf(wallet), 8);
  log(`  liquidada, cobrador 2 USDC, wallet 8. tx ${first.settlementTx}`);
  results.normal = first.settlementTx;

  log("\nB. Cero intervalos");
  const b = await open();
  await b.run.start();
  const zero = await b.run.stop();
  assert.equal(zero.state, "refunded");
  assert.equal(await usdcOf(wallet), 8);
  log(`  reembolsada completa. tx ${zero.settlementTx}`);
  results.cero = zero.settlementTx;

  log("\nC. Pestaña cerrada y servidor reiniciado");
  const c = await open();
  await c.run.start();
  await until("un latido", () => c.run.session.signedIntervals >= 1);
  c.run.detach(); // se cerró la pestaña
  meter!.stop();
  await boot(5);
  const restarted = await meter!.get(c.id);
  assert.equal(restarted.pauseReason, "server_restart");
  assert.equal(restarted.runningMs, 10_000);
  await until("cierre por abandono", async () => (await meter.get(c.id)).state === "settled");
  assert.equal(await usdcOf(payee.publicKey()), 3);
  assert.equal(await usdcOf(wallet), 7);
  results.abandono = (await meter!.get(c.id)).settlementTx;
  log(`  pausada en 10 s, luego liquidada por 1 USDC. tx ${results.abandono}`);

  log("\nD. El cobrador no cierra: close_start y refund solo con la passkey");
  const d = await open();
  d.run.detach();
  meter!.stop(); // el servidor desaparece
  const submitAsPayer = testnetSubmit(); // el relayer público no admite estas llamadas
  results.closeStart = await d.client.startRefund(d.run.channel, submitAsPayer);
  const from = (await server.getLatestLedger()).sequence;
  log(`  close_start tx ${results.closeStart}; esperando 12 ledgers`);
  await until("plazo", async () => (await server.getLatestLedger()).sequence >= from + 13, 180);
  results.refund = await d.client.refund(d.run.channel, submitAsPayer);
  assert.equal(await usdcOf(wallet), 7);
  assert.equal(await usdcOf(d.run.channel), 0);
  log(`  reembolso completo. tx ${results.refund}`);

  http.close();
  log(`\nOK\n${JSON.stringify(results, null, 2)}`);
}

main().then(() => process.exit(0), (error) => {
  console.error("\nFALLÓ:", error instanceof Error ? error.stack : error);
  process.exit(1);
});
