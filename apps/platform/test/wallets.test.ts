// El registro de nacimiento de las wallets: solo entra lo que la red confirma.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Account, Address, Keypair, Operation, TransactionBuilder, hash } from "@stellar/stellar-sdk";
import { loadConfig } from "../server/config.ts";
import { migrate, openDb, type Db } from "../server/db.ts";
import { DEPLOYER, birthFrom, createWallets } from "../server/wallets.ts";

const config = loadConfig({});
const dir = mkdtempSync(join(tmpdir(), "tm-wallets-"));
const chain = new Map<string, { envelopeXdr: string; ledger: number }>();
let db: Db;
let wallets: ReturnType<typeof createWallets>;
before(async () => {
  db = await openDb({ dataDir: dir });
  await migrate(db);
  wallets = createWallets(db, config, async (txHash) => chain.get(txHash) ?? null);
});
after(async () => {
  await db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Una transacción de creación de wallet, como la que arma smart-account-kit. */
function deploy(credentialId: string, { deployer = DEPLOYER, wasm = config.accountWasmHash } = {}) {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"),
    { fee: "100", networkPassphrase: config.passphrase })
    .addOperation(Operation.createCustomContract({
      address: new Address(deployer), wasmHash: Buffer.from(wasm, "hex"),
      salt: Buffer.from(hash(Buffer.from(credentialId, "base64url"))),
    })).setTimeout(30).build();
  const txHash = Buffer.from(tx.hash()).toString("hex");
  chain.set(txHash, { envelopeXdr: tx.toXDR(), ledger: 7 });
  return { txHash, envelopeXdr: tx.toXDR() };
}
const credential = () => randomBytes(32).toString("base64url");
const rejected = { code: "registro_invalido" };

test("guarda lo que dice la red y devuelve solo datos públicos", async () => {
  const id = credential();
  const { txHash, envelopeXdr } = deploy(id);
  await wallets.register({ credentialId: id, txHash });
  assert.deepEqual(await wallets.lookup({ credentialId: id }), {
    contractId: birthFrom(config, id, envelopeXdr), birthWasmHash: config.accountWasmHash,
    creationTransactionHash: txHash, creationLedger: 7,
  });
  await assert.rejects(wallets.lookup({ credentialId: credential() }), { code: "sin_registro" });
});

test("nadie puede asociar la cuenta de otro a una credencial, ni inventarla", async () => {
  const victim = credential();
  const attacker = credential();
  const theirs = deploy(victim);
  // La transacción de otro no sirve para mi credencial, ni la mía para la suya.
  await assert.rejects(wallets.register({ credentialId: attacker, txHash: theirs.txHash }), rejected);
  await assert.rejects(wallets.register({ credentialId: victim, txHash: deploy(attacker).txHash }), rejected);
  // Otro desplegador, otro código, transacción que la red no conoce, datos mal formados.
  await assert.rejects(wallets.register({ credentialId: victim,
    txHash: deploy(victim, { deployer: Keypair.random().publicKey() }).txHash }), rejected);
  await assert.rejects(wallets.register({ credentialId: victim,
    txHash: deploy(victim, { wasm: "00".repeat(32) }).txHash }), rejected);
  await assert.rejects(wallets.register({ credentialId: victim, txHash: "ab".repeat(32) }), rejected);
  await assert.rejects(wallets.register({ credentialId: "x", txHash: theirs.txHash }), rejected);
  await assert.rejects(wallets.lookup({ credentialId: victim }), { code: "sin_registro" });
});
