// Todo lo que el medidor le pide a la cadena. Reemplazable en pruebas.
import {
  Account, Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder,
  rpc, nativeToScVal, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { Store, getLatestCommitment } from "@stellar/mpp/channel/server";
import { PASSPHRASE, RPC_URL } from "@time-meter/protocol";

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
  operator: string;
  feeBps: number;
  feeRecipient: string;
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
  /** Autorizado en cada canal a cerrar (`operator_close`). Puede ser el propio cobrador. */
  operator: Keypair;
  /** Paga las comisiones de red. Por defecto, el operador. */
  sponsor?: Keypair;
  rpcUrl?: string;
  maxFeeStroops?: number;
}): Chain {
  const { operator, sponsor = operator, rpcUrl = RPC_URL, maxFeeStroops = 20_000_000 } = options;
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
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Simulation failed: ${sim.error}`);
    return sim.result!.retval;
  };

  /** Simula, firma con `source`, envía y espera. */
  const send = (source: Keypair, op: xdr.Operation) => serial(async () => {
    const account = await server.getAccount(source.publicKey());
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(op).setTimeout(120).build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Transaction rejected: ${sim.error}`);
    const prepared = rpc.assembleTransaction(tx, sim).build();
    if (Number(prepared.fee) > maxFeeStroops) throw new Error(`Fee ${prepared.fee} is above the limit`);
    prepared.sign(source);
    const sent = await server.sendTransaction(prepared);
    if (sent.status !== "PENDING") throw new Error(`Submission rejected: ${sent.status}`);
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(`Transaction ${done.status}: ${sent.hash}`);
    return sent.hash;
  });
  // La cuenta operadora es la fuente de la transacción: eso satisface su autorización.
  const operatorClose = (channel: string, amount: bigint, signature: Uint8Array) => send(operator,
    new Contract(channel).call("operator_close",
      nativeToScVal(amount, { type: "i128" }), nativeToScVal(Buffer.from(signature), { type: "bytes" })));

  return {
    async checkPayee(address, token) {
      // Falla si la cuenta no existe o no tiene trustline del token.
      await simulate(new Contract(token).call("balance", new Address(address).toScVal()));
    },

    async channelAddress(func) {
      return scValToNative(await simulate(Operation.invokeHostFunction({ func, auth: [] }))) as string;
    },

    deploy: (func, auth) => send(sponsor, Operation.invokeHostFunction({ func, auth })),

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
        operator: String(fields.get("Operator")),
        feeBps: Number(fields.get("FeeBps")),
        feeRecipient: String(fields.get("FeeRecipient")),
      };
    },

    closeZero: (channel, signature) => operatorClose(channel, 0n, signature),

    async closeLatest(channel, store) {
      const latest = await getLatestCommitment({ store, channel });
      return latest ? operatorClose(channel, latest.amount, latest.signature) : null;
    },
  };
}
