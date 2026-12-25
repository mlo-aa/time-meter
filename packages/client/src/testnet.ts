import { BASE_FEE, Keypair, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { PASSPHRASE, RPC_URL } from "@time-meter/protocol";

/**
 * SOLO TESTNET. Envía `{func, auth}` pagando la comisión con una cuenta temporal
 * de Friendbot, para recuperar el depósito sin depender del cobrador ni de un relayer.
 */
export function testnetSubmit(rpcUrl = RPC_URL) {
  return async (func: string, auth: string[]): Promise<string> => {
    const server = new rpc.Server(rpcUrl);
    const source = Keypair.random();
    const funded = await fetch(`https://friendbot.stellar.org/?addr=${source.publicKey()}`);
    if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}`);
    const tx = new TransactionBuilder(await server.getAccount(source.publicKey()), {
      fee: BASE_FEE, networkPassphrase: PASSPHRASE,
    }).addOperation(Operation.invokeHostFunction({
      func: xdr.HostFunction.fromXdr(func, "base64"),
      auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")),
    })).setTimeout(120).build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Simulation failed: ${sim.error}`);
    const prepared = rpc.assembleTransaction(tx, sim).build();
    prepared.sign(source);
    const sent = await server.sendTransaction(prepared);
    if (sent.status !== "PENDING") throw new Error(`Submission rejected: ${sent.status}`);
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(`Transaction ${done.status}: ${sent.hash}`);
    return sent.hash;
  };
}
