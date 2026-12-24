// Lo que el cliente necesita de la cadena. Reemplazable en pruebas.
import { Account, BASE_FEE, Keypair, Operation, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { PASSPHRASE, RPC_URL } from "@time-meter/protocol";

export interface ClientChain {
  /** Simula una operación (sin firmas) para saber qué hay que autorizar. */
  simulate(op: xdr.Operation): Promise<{ result: unknown; auth: xdr.SorobanAuthorizationEntry[] }>;
  latestLedger(): Promise<number>;
}

export function rpcChain(rpcUrl = RPC_URL): ClientChain {
  const server = new rpc.Server(rpcUrl);
  return {
    async simulate(op) {
      const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
        fee: BASE_FEE, networkPassphrase: PASSPHRASE,
      }).addOperation(op).setTimeout(120).build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Simulación fallida: ${sim.error}`);
      return { result: scValToNative(sim.result!.retval), auth: sim.result!.auth };
    },
    latestLedger: async () => (await server.getLatestLedger()).sequence,
  };
}

export const hostFunctionOf = (op: xdr.Operation): xdr.HostFunction => {
  if (op.body.type !== "invokeHostFunction") throw new Error("Operación inesperada");
  return op.body.invokeHostFunctionOp.hostFunction;
};
export { Operation };
