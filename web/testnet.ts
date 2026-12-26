// Utilidades de la página de prueba. SOLO TESTNET: cuentas temporales de Friendbot.
import {
  Account, Address, Asset, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { PASSPHRASE, RPC_URL, USDC, USDC_CONTRACT } from "../packages/protocol/src/index.ts";

const server = new rpc.Server(RPC_URL);

async function submit(source: Keypair, op: xdr.Operation, soroban = false) {
  let tx = new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: "10000", networkPassphrase: PASSPHRASE,
  }).addOperation(op).setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") throw new Error(`Submission rejected: ${sent.status}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`Transaction ${done.status}: ${sent.hash}`);
  return sent.hash;
}

/** Cuenta nueva con XLM de Friendbot y trustline de USDC. */
export async function newAccount() {
  const account = Keypair.random();
  const funded = await fetch(`https://friendbot.stellar.org/?addr=${account.publicKey()}`);
  if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}`);
  await submit(account, Operation.changeTrust({ asset: USDC }));
  return account;
}

/**
 * Deja una cuenta G lista para recibir USDC: la crea con Friendbot si no existe y, si le falta la
 * trustline, la agrega con la firma de su dueño.
 */
export async function prepareAccount(address: string, sign: (xdr: string) => Promise<string>) {
  if (await usdcOf(address).then(() => true, () => false)) return;
  // Friendbot rechaza las cuentas que ya existen; con esas se sigue igual.
  await fetch(`https://friendbot.stellar.org/?addr=${address}`);
  const tx = new TransactionBuilder(await server.getAccount(address), {
    fee: "10000", networkPassphrase: PASSPHRASE,
  }).addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(120).build();
  const sent = await server.sendTransaction(TransactionBuilder.fromXDR(await sign(tx.toXDR()), PASSPHRASE));
  if (sent.status !== "PENDING") throw new Error(`Submission rejected: ${sent.status}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`Transaction ${done.status}: ${sent.hash}`);
}

/** Compra USDC de prueba en el DEX y lo manda a la smart wallet. */
export async function fundWallet(wallet: string, usdc: number) {
  const operator = await newAccount();
  await submit(operator, Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: "500", destination: operator.publicKey(),
    destAsset: USDC, destAmount: String(usdc),
  }));
  return submit(operator, new Contract(USDC_CONTRACT).call(
    "transfer", new Address(operator.publicKey()).toScVal(), new Address(wallet).toScVal(),
    nativeToScVal(BigInt(usdc) * 10_000_000n, { type: "i128" }),
  ), true);
}

export async function usdcOf(address: string) {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
    fee: BASE_FEE, networkPassphrase: PASSPHRASE,
  }).addOperation(new Contract(USDC_CONTRACT).call("balance", new Address(address).toScVal()))
    .setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(sim.error);
  return Number(scValToNative(sim.result!.retval) as bigint) / 1e7;
}
