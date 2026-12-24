// Todo lo que el medidor le pide a la cadena. Reemplazable en pruebas.
import {
  Account, Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder,
  rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { Store, close, closeWithLatestCommitment } from "@stellar/mpp/channel/server";
import { NETWORK, PASSPHRASE, RPC_URL } from "@time-meter/protocol";

export interface ChannelInfo {
  wasmHash: string;
  token: string;
  from: string;
  to: string;
  commitmentKey: string;
  refundWaitingPeriod: number;
  balance: bigint;
  withdrawn: bigint;
  closeStarted: boolean;
}

export interface Chain {
  checkPayee(payee: string, token: string): Promise<void>;
  /** Simula el despliegue (sin firmas) y devuelve la dirección que tendrá el canal. */
  channelAddress(func: xdr.HostFunction): Promise<string>;
  /** Patrocina y envía el despliegue firmado por el pagador. */
  deploy(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Promise<string>;
  readChannel(channel: string): Promise<ChannelInfo | null>;
  /** Cierra sin cobrar, con el compromiso de 0. */
  closeZero(channel: string, signature: Buffer): Promise<string>;
  /** Cierra con el compromiso más alto guardado. `null` si no había nada que enviar. */
  closeLatest(channel: string, store: Store.AtomicStore): Promise<string | null>;
}

export function stellarChain(options: {
  payee: Keypair;
  sponsor?: Keypair;
  rpcUrl?: string;
  maxFeeStroops?: number;
}): Chain {
  const { payee, sponsor = payee, rpcUrl = RPC_URL, maxFeeStroops = 20_000_000 } = options;
  const server = new rpc.Server(rpcUrl);

  // Un envío a la vez: dos transacciones de la misma cuenta chocan por la secuencia.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  };

  const simulate = async (op: xdr.Operation) => {
    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
      fee: BASE_FEE, networkPassphrase: PASSPHRASE,
    }).addOperation(op).setTimeout(60).build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Simulación fallida: ${sim.error}`);
    return sim.result!.retval;
  };

  const closeOptions = { feePayer: { envelopeSigner: payee, feeBumpSigner: options.sponsor }, network: NETWORK, rpcUrl };

  return {
    async checkPayee(address, token) {
      if (address !== payee.publicKey()) {
        throw new Error("payee debe ser la cuenta cuya llave tiene el servidor (close la exige)");
      }
      // Falla si la cuenta no existe o no tiene trustline del token.
      await simulate(new Contract(token).call("balance", new Address(address).toScVal()));
    },

    async channelAddress(func) {
      return scValToNative(await simulate(Operation.invokeHostFunction({ func, auth: [] }))) as string;
    },

    deploy: (func, auth) => serial(async () => {
      const account = await server.getAccount(sponsor.publicKey());
      const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(Operation.invokeHostFunction({ func, auth }))
        .setTimeout(120)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Despliegue rechazado: ${sim.error}`);
      const prepared = rpc.assembleTransaction(tx, sim).build();
      if (Number(prepared.fee) > maxFeeStroops) throw new Error(`Comisión ${prepared.fee} sobre el tope`);
      prepared.sign(sponsor);
      const sent = await server.sendTransaction(prepared);
      if (sent.status !== "PENDING") throw new Error(`Envío rechazado: ${sent.status}`);
      const done = await server.pollTransaction(sent.hash, { attempts: 30 });
      if (done.status !== "SUCCESS") throw new Error(`Despliegue ${done.status}: ${sent.hash}`);
      return sent.hash;
    }),

    async readChannel(channel) {
      const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
        contract: new Address(channel).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }));
      const response = await server.getLedgerEntries(key);
      const entry = response.entries[0]?.val;
      if (entry?.type !== "contractData") return null;
      const value = entry.contractData.val;
      if (value.type !== "scvContractInstance") return null;
      const instance = value.instance;
      if (instance.executable.type !== "contractExecutableWasm") return null;
      const fields = new Map<string, unknown>();
      for (const item of instance.storage ?? []) {
        fields.set(String((scValToNative(item.key) as string[])[0]), scValToNative(item.val));
      }
      const token = String(fields.get("Token"));
      const balance = scValToNative(
        await simulate(new Contract(token).call("balance", new Address(channel).toScVal())),
      ) as bigint;
      return {
        wasmHash: Buffer.from(instance.executable.wasmHash.toXdr()).toString("hex"),
        token,
        from: String(fields.get("From")),
        to: String(fields.get("To")),
        commitmentKey: Buffer.from(fields.get("CommitmentKey") as Uint8Array).toString("hex"),
        refundWaitingPeriod: Number(fields.get("RefundWaitingPeriod")),
        balance,
        withdrawn: BigInt((fields.get("WithdrawnAmount") as bigint | undefined) ?? 0),
        closeStarted: fields.has("CloseEffectiveAtLedger"),
      };
    },

    closeZero: (channel, signature) =>
      serial(() => close({ channel, amount: 0n, signature, ...closeOptions })),

    closeLatest: (channel, store) =>
      serial(() => closeWithLatestCommitment({ channel, store, ...closeOptions })),
  };
}
