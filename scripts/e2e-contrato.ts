// Sube el contrato de contracts/ a Testnet y prueba operador, comisión y reembolso con canales reales.
// Antes: cargo build --release --target wasm32v1-none -p channel (dentro de contracts/).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { smartAccountWallet, testnetSubmit } from "../packages/client/src/index.ts";
import { PASSPHRASE, RPC_URL, USDC_CONTRACT, commitmentBytes, fromHex } from "../packages/protocol/src/index.ts";
import { fundWallet, newAccount } from "../web/testnet.ts";
import { softPasskey } from "./soft-passkey.ts";

const server = new rpc.Server(RPC_URL);
const txs: Record<string, string> = {};
const USDC1 = 10_000_000n;
const DEPOSIT = 5n * USDC1;
const address = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });

async function build(source: Keypair, op: xdr.Operation) {
  return new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: BASE_FEE, networkPassphrase: PASSPHRASE,
  }).addOperation(op).setTimeout(120).build();
}
/** Firma solo la cuenta `source`; devuelve el estado final sin lanzar si falla. */
async function send(source: Keypair, op: xdr.Operation) {
  const tx = await server.prepareTransaction(await build(source, op));
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  assert.equal(sent.status, "PENDING", `envío rechazado: ${sent.status}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 40 });
  return { status: done.status, hash: sent.hash };
}
async function ok(label: string, source: Keypair, op: xdr.Operation) {
  const done = await send(source, op);
  assert.equal(done.status, "SUCCESS", `${label}: ${done.hash}`);
  txs[label] = done.hash;
  console.log(`  ${label}: ${done.hash}`);
}
async function read(contract: string, fn: string, ...args: xdr.ScVal[]) {
  const sim = await server.simulateTransaction(await build(Keypair.fromSecret(sponsorSecret), new Contract(contract).call(fn, ...args)));
  assert.ok(rpc.Api.isSimulationSuccess(sim), fn);
  return scValToNative(sim.result!.retval);
}
const balance = async (who: string) => (await read(USDC_CONTRACT, "balance", address(who))) as bigint;
let sponsorSecret = "";

async function main() {
  const wasm = readFileSync(new URL("../contracts/target/wasm32v1-none/release/channel.wasm", import.meta.url));
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  console.log("WASM", wasmHash, wasm.length, "bytes");

  const [operator, payee, platform] = [await newAccount(), await newAccount(), await newAccount()];
  sponsorSecret = operator.secret();
  const noTrustline = Keypair.random();
  const stranger = Keypair.random();
  for (const kp of [noTrustline, stranger]) {
    assert.ok((await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`)).ok);
  }
  await ok("subir WASM", operator, Operation.uploadContractWasm({ wasm }));

  const kit = new SmartAccountKit({
    rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
    accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
    relayerUrl: "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev",
    storage: new MemoryStorage(), rpId: "localhost", allowedOrigins: ["http://localhost"],
    webAuthn: softPasskey("localhost", "http://localhost") as never,
  });
  const made = await kit.createWallet("time-meter", "contrato", { autoSubmit: true });
  assert.ok(made.submitResult?.success);
  const wallet = smartAccountWallet(kit);
  await fundWallet(wallet.address, 25);

  /** Despliega un canal como lo haría el navegador: la smart wallet autoriza, otra cuenta paga. */
  async function open(label: string, feeBps: number, feeRecipient: string, waiting = 720) {
    const session = Keypair.random();
    const op = Operation.createCustomContract({
      address: new Address(wallet.address), wasmHash: fromHex(wasmHash) as never,
      salt: Keypair.random().rawPublicKey(),
      constructorArgs: [
        address(USDC_CONTRACT), address(wallet.address), nativeToScVal(session.rawPublicKey(), { type: "bytes" }),
        address(payee.publicKey()), i128(DEPOSIT), u32(waiting),
        address(operator.publicKey()), u32(feeBps), address(feeRecipient),
      ],
    });
    const sim = await server.simulateTransaction(await build(operator, op));
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(sim.error);
    const channel = String(scValToNative(sim.result!.retval));
    const expiration = (await server.getLatestLedger()).sequence + 100;
    const auth = [];
    for (const entry of sim.result!.auth) auth.push(await wallet.signAuthEntry(entry, { expiration }));
    await ok(label, operator, Operation.invokeHostFunction({
      func: (op.body as any).invokeHostFunctionOp.hostFunction, auth,
    }));
    const signed = (amount: bigint) =>
      [i128(amount), nativeToScVal(session.sign(commitmentBytes(channel, amount) as never), { type: "bytes" })];
    const call = (fn: string, ...args: xdr.ScVal[]) => new Contract(channel).call(fn, ...args);
    return { channel, signed, call };
  }
  const snapshot = async () => ({
    wallet: await balance(wallet.address), payee: await balance(payee.publicKey()),
    platform: await balance(platform.publicKey()),
  });
  const delta = (a: Awaited<ReturnType<typeof snapshot>>, b: Awaited<ReturnType<typeof snapshot>>) =>
    ({ wallet: b.wallet - a.wallet, payee: b.payee - a.payee, platform: b.platform - a.platform });

  console.log("A. Operador: cierre parcial y final con comisión de 2,5 %");
  let before = await snapshot();
  const a = await open("A abrir canal", 250, platform.publicKey());
  await ok("A operator_settle 1 USDC", operator, a.call("operator_settle", ...a.signed(USDC1)));
  assert.deepEqual(delta(before, await snapshot()), { wallet: -DEPOSIT, payee: 9_750_000n, platform: 250_000n });
  const total = 30_000_001n;
  await ok("A operator_close 3.0000001 USDC", operator, a.call("operator_close", ...a.signed(total)));
  assert.deepEqual(delta(before, await snapshot()), { wallet: -total, payee: total - 750_000n, platform: 750_000n });
  assert.equal(await balance(a.channel), 0n);

  console.log("B. El cobrador cierra por su cuenta; un extraño no puede");
  before = await snapshot();
  const b = await open("B abrir canal", 250, platform.publicKey());
  for (const fn of ["operator_close", "close"]) {
    const denied = await send(stranger, b.call(fn, ...b.signed(0n)));
    assert.equal(denied.status, "FAILED", `un extraño pudo ${fn}`);
    txs[`B extraño ${fn} rechazado`] = denied.hash;
    console.log(`  extraño ${fn}: rechazada ${denied.hash}`);
  }
  assert.equal(await balance(b.channel), DEPOSIT);
  await ok("B close del cobrador 1 USDC", payee, b.call("close", ...b.signed(USDC1)));
  assert.deepEqual(delta(before, await snapshot()), { wallet: -USDC1, payee: 9_750_000n, platform: 250_000n });

  console.log("C. La plataforma no puede recibir la comisión");
  before = await snapshot();
  const c = await open("C abrir canal", 1000, noTrustline.publicKey());
  await ok("C operator_close 1 USDC", operator, c.call("operator_close", ...c.signed(USDC1)));
  assert.deepEqual(delta(before, await snapshot()), { wallet: -USDC1, payee: USDC1, platform: 0n });

  console.log("D. Nadie cierra: close_start y refund, sin comisión");
  before = await snapshot();
  const d = await open("D abrir canal", 1000, platform.publicKey(), 12);
  const reclaim = async (fn: "close_start" | "refund") => {
    const op = d.call(fn);
    const sim = await server.simulateTransaction(await build(operator, op));
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(sim.error);
    const expiration = (await server.getLatestLedger()).sequence + 100;
    const auth: string[] = [];
    for (const entry of sim.result!.auth) auth.push((await wallet.signAuthEntry(entry, { expiration })).toXdr("base64"));
    txs[`D ${fn}`] = await testnetSubmit()((op.body as any).invokeHostFunctionOp.hostFunction.toXdr("base64"), auth);
    console.log(`  D ${fn}: ${txs[`D ${fn}`]}`);
  };
  await reclaim("close_start");
  const ready = (await server.getLatestLedger()).sequence + 13;
  while ((await server.getLatestLedger()).sequence < ready) await new Promise((r) => setTimeout(r, 3000));
  await reclaim("refund");
  assert.deepEqual(delta(before, await snapshot()), { wallet: 0n, payee: 0n, platform: 0n });

  console.log("E. Comisión sobre el tope");
  // En la red, un fallo del constructor llega como InvalidAction, sin el código del contrato
  // (FeeTooHigh se comprueba en las pruebas del contrato). La apertura con 1000 en C es el control.
  await assert.rejects(open("E no debe abrir", 1001, platform.publicKey()), /InvalidAction/);
  console.log("  1001 rechazada; 1000 se aceptó en C y D");

  console.log("OK");
  console.log(JSON.stringify({ wasmHash, operator: operator.publicKey(), txs }, null, 2));
}

main().then(() => process.exit(0), (error) => {
  console.error("FALLÓ:", error);
  console.log(JSON.stringify(txs, null, 2));
  process.exit(1);
});
