// Prueba de riesgo (Testnet): smart wallet como funder de un canal one-way,
// 3 compromisos acumulados vía MPP y cierre. Verifica saldos.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  Account, Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, StrKey,
  TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { Mppx as ClientMppx } from "mppx/client";
import { stellar as clientStellar } from "@stellar/mpp/channel/client";
import {
  Mppx as ServerMppx, Store, close, closeWithLatestCommitment, stellar as serverStellar,
} from "@stellar/mpp/channel/server";
import { MemoryStorage, SmartAccountKit } from "smart-account-kit";
import { softPasskey } from "./soft-passkey.ts";

const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const RELAYER_URL = "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev";
const ACCOUNT_WASM = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const CHANNEL_WASM = "53d78c2ea887f6dbe2d5f59b0ca2be06d4618a38f9b326b354345b52471602af";
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const USDC_SAC = USDC.contractId(PASSPHRASE);

const server = new rpc.Server(RPC_URL);
const txs: [string, string][] = [];
const fmt = (units: bigint) => (Number(units) / 1e7).toFixed(7);
const log = (msg: string) => console.log(msg);
const record = (label: string, hash: string) => {
  txs.push([label, hash]);
  log(`  tx ${label}: ${hash}`);
};

async function friendbot(kp: Keypair) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  assert.ok(res.ok, `friendbot ${res.status}`);
}

async function submit(label: string, source: Keypair, op: xdr.Operation, soroban = false) {
  const account = await server.getAccount(source.publicKey());
  let tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: PASSPHRASE })
    .addOperation(op).setTimeout(120).build();
  if (soroban) {
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      if (process.env.DEBUG) for (const e of sim.events ?? []) {
        console.error(JSON.stringify(e.event.body.v0?.data ? [e.event.body.v0.topics.map(scValToNative), scValToNative(e.event.body.v0.data)] : e, (_, v) => typeof v === "bigint" ? String(v) : v?.type === "Buffer" ? Buffer.from(v.data).toString("hex").slice(0, 16) : v).slice(0, 500));
      }
      throw new Error(`${label}: ${sim.error.slice(0, 1500)}`);
    }
    tx = rpc.assembleTransaction(tx, sim).build();
  }
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  assert.equal(sent.status, "PENDING", `${label}: ${sent.status}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  assert.equal(done.status, "SUCCESS", `${label}: ${done.status}`);
  record(label, sent.hash);
}

async function read(contractId: string, fn: string, ...args: xdr.ScVal[]) {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
    fee: BASE_FEE, networkPassphrase: PASSPHRASE,
  }).addOperation(new Contract(contractId).call(fn, ...args)).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${fn}: ${JSON.stringify(sim)}`);
  return scValToNative(sim.result!.retval);
}
const usdcOf = async (address: string): Promise<bigint> =>
  read(USDC_SAC, "balance", new Address(address).toScVal());

const countContexts = (node: xdr.SorobanAuthorizedInvocation): number =>
  1 + node.subInvocations.reduce((n, sub) => n + countContexts(sub), 0);

async function main() {
  const operator = Keypair.random(); // consigue USDC de prueba
  const payee = Keypair.random(); // cobrador
  const commitmentKey = Keypair.random(); // llave por sesión
  await Promise.all([friendbot(operator), friendbot(payee)]);
  log("1. Cuentas de Testnet fondeadas por Friendbot");

  // USDC de Circle comprado en el DEX de Testnet (sin faucet web).
  await submit("trustline operador", operator, Operation.changeTrust({ asset: USDC }));
  await submit("compra 25 USDC", operator, Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: "100", destination: operator.publicKey(),
    destAsset: USDC, destAmount: "25",
  }));
  await submit("trustline cobrador", payee, Operation.changeTrust({ asset: USDC }));

  log("2. Smart wallet con passkey (software), comisiones patrocinadas");
  const passkey = softPasskey("localhost", "http://localhost");
  const kit = new SmartAccountKit({
    rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE, accountWasmHash: ACCOUNT_WASM,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER, relayerUrl: RELAYER_URL,
    storage: new MemoryStorage(), rpId: "localhost", allowedOrigins: ["http://localhost"],
    webAuthn: passkey as never,
  });
  const created = await kit.createWallet("time-meter", "risk-test", { autoSubmit: true });
  assert.ok(created.submitResult?.success, `wallet: ${JSON.stringify(created.submitResult)}`);
  const wallet = created.contractId;
  record("crear smart wallet", created.submitResult.hash);
  log(`  wallet ${wallet}`);

  const deposit = 20_0000000n; // tarifa 20.00 USDC/h × 3600 s
  await submit("fondear wallet 20 USDC", operator, new Contract(USDC_SAC).call(
    "transfer",
    new Address(operator.publicKey()).toScVal(),
    new Address(wallet).toScVal(),
    nativeToScVal(deposit, { type: "i128" }),
  ), true);

  const openChannel = async (label: string, commitmentKey: Keypair, amount: bigint) => {
    const deployOp = Operation.createCustomContract({
      address: new Address(wallet),
      wasmHash: Buffer.from(CHANNEL_WASM, "hex"),
      salt: randomBytes(32),
      constructorArgs: [
        new Address(USDC_SAC).toScVal(),
        new Address(wallet).toScVal(),
        nativeToScVal(Buffer.from(commitmentKey.rawPublicKey()), { type: "bytes" }),
        new Address(payee.publicKey()).toScVal(),
        nativeToScVal(amount, { type: "i128" }),
        nativeToScVal(100, { type: "u32" }), // refund_waiting_period en ledgers
      ],
    });
    const draft = new TransactionBuilder(await server.getAccount(operator.publicKey()), {
      fee: BASE_FEE, networkPassphrase: PASSPHRASE,
    }).addOperation(deployOp).setTimeout(120).build();
    const sim = await server.simulateTransaction(draft);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`simular deploy: ${JSON.stringify(sim)}`);
    const channelId = scValToNative(sim.result!.retval) as string;
    const expiration = (await server.getLatestLedger()).sequence + 200;
    const auth = [];
    for (const entry of sim.result!.auth) {
      // Un ID de regla por cada contexto del árbol (despliegue, constructor, transfer).
      const contextRuleIds = Array(countContexts(entry.rootInvocation)).fill(0);
      auth.push(await kit.signAuthEntry(entry, { contextRuleIds, expiration }));
    }
    // El relayer público solo permite desplegar smart wallets, así que la comisión
    // la paga una cuenta patrocinadora propia (aquí, el operador).
    const hostOp = draft.operations[0] as Operation.InvokeHostFunction;
    await submit(
      label, operator,
      Operation.invokeHostFunction({ func: hostOp.func, auth }), true,
    );
    return channelId;
  };

  log("3. Desplegar canal con la smart wallet como funder");
  const channelId = await openChannel("desplegar y financiar canal", commitmentKey, deposit);
  log("4. Tres compromisos acumulados (cliente y servidor MPP)");
  const store = Store.memory();
  const mppServer = ServerMppx.create({
    secretKey: randomBytes(32).toString("hex"),
    methods: [serverStellar.channel({
      channel: channelId,
      commitmentKey: StrKey.encodeEd25519PublicKey(Buffer.from(commitmentKey.rawPublicKey())),
      recipient: payee.publicKey(), currency: USDC_SAC, store, network: "stellar:testnet",
    })],
  });
  const mppClient = ClientMppx.create({
    polyfill: false,
    methods: [clientStellar.channel({
      commitmentKey, allowedChannels: [channelId], store: Store.memory(),
    })],
  });
  // 1 minuto a 20.00 USDC/h = 33333333.33… unidades base; el acumulado trunca.
  const cumulative = (seconds: bigint) => (deposit * seconds) / 3600n;
  let previous = 0n;
  let replayed = "";
  for (const minute of [1n, 2n, 3n]) {
    const amount = cumulative(minute * 60n);
    const route = mppServer.channel({ amount: fmt(amount - previous), channel: channelId });
    const first = await route(new Request("http://localhost/tick"));
    assert.equal(first.status, 402);
    replayed = await mppClient.createCredential(first.challenge as Response);
    const second = await route(new Request("http://localhost/tick", {
      headers: { Authorization: replayed },
    }));
    assert.equal(second.status, 200, "el servidor rechazó el compromiso");
    previous = amount;
    log(`  minuto ${minute}: acumulado ${fmt(amount)} USDC, aceptado`);
  }
  const again = await mppServer.channel({ amount: "0.3333333", channel: channelId })(
    new Request("http://localhost/tick", { headers: { Authorization: replayed } }),
  );
  assert.equal(again.status, 402);
  log("  firma repetida: rechazada");

  log("5. Cerrar con el compromiso guardado por el servidor");
  const closeParams = {
    channel: channelId, store, feePayer: { envelopeSigner: payee },
    network: "stellar:testnet" as const,
  };
  const closeHash = await closeWithLatestCommitment(closeParams);
  assert.ok(closeHash);
  record("cerrar canal", closeHash);
  assert.equal(await closeWithLatestCommitment(closeParams), null);
  log("  segundo cierre: no envía nada");
  const last = { amount: previous };

  const [payeeBal, walletBal, channelBal] = await Promise.all(
    [payee.publicKey(), wallet, channelId].map(usdcOf),
  );
  log(`\nSaldos USDC: cobrador ${fmt(payeeBal)}, wallet ${fmt(walletBal)}, canal ${fmt(channelBal)}`);
  assert.equal(payeeBal, last!.amount);
  assert.equal(walletBal, deposit - last!.amount);
  assert.equal(channelBal, 0n);
  log("\n6. Caso de 0 minutos: cerrar con un compromiso de 0");
  await submit("fondear wallet 1 USDC", operator, new Contract(USDC_SAC).call(
    "transfer", new Address(operator.publicKey()).toScVal(), new Address(wallet).toScVal(),
    nativeToScVal(1_0000000n, { type: "i128" }),
  ), true);
  const before = await usdcOf(wallet);
  const zeroKey = Keypair.random();
  const zeroChannel = await openChannel("desplegar canal (0 minutos)", zeroKey, 1_0000000n);
  const zeroBytes = Buffer.from(
    await read(zeroChannel, "prepare_commitment", nativeToScVal(0n, { type: "i128" })),
  );
  record("cerrar canal en 0", await close({
    channel: zeroChannel, amount: 0n, signature: zeroKey.sign(zeroBytes),
    feePayer: { envelopeSigner: payee }, network: "stellar:testnet",
  }));
  assert.equal(await usdcOf(zeroChannel), 0n);
  assert.equal(await usdcOf(wallet), before);
  log("  se devolvió el depósito completo");
  log("\nOK: la prueba de riesgo pasó.");
  log(JSON.stringify({ wallet, channelId, payee: payee.publicKey(), txs }, null, 2));
}

main().catch((err) => {
  console.error("\nFALLÓ:", err instanceof Error ? err.stack : err);
  process.exit(1);
});
