// Everything the meter asks of the chain. Replaceable in tests.
import {
  Account, Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder,
  rpc, nativeToScVal, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { Store, getLatestCommitment } from "@stellar/mpp/channel/server";
import { PASSPHRASE, RPC_URL } from "@maria-protocol/protocol";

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
  /** Simulates the deploy (unsigned) and returns the address the channel will have. */
  channelAddress(func: xdr.HostFunction): Promise<string>;
  /** Sponsors and submits the deploy signed by the payer. */
  deploy(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Promise<string>;
  readChannel(channel: string): Promise<ChannelInfo | null>;
  /** Closes without charging, with the 0 commitment. */
  closeZero(channel: string, signature: Buffer): Promise<string>;
  /** Closes with the highest stored commitment. `null` if there was nothing to send. */
  closeLatest(channel: string, store: Store.AtomicStore): Promise<string | null>;
}

export function stellarChain(options: {
  /** Authorized on every channel to close (`operator_close`). May be the payee. */
  operator: Keypair;
  /** Pays network fees. Defaults to the operator. */
  sponsor?: Keypair;
  rpcUrl?: string;
  maxFeeStroops?: number;
}): Chain {
  const { operator, sponsor = operator, rpcUrl = RPC_URL, maxFeeStroops = 20_000_000 } = options;
  const server = new rpc.Server(rpcUrl);

  // One submission at a time: two transactions from one account collide on the sequence number.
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

  /** Simulates, signs with `source`, submits and waits. */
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
  // The operator account is the transaction source: that satisfies its authorization.
  const operatorClose = (channel: string, amount: bigint, signature: Uint8Array) => send(operator,
    new Contract(channel).call("operator_close",
      nativeToScVal(amount, { type: "i128" }), nativeToScVal(Buffer.from(signature), { type: "bytes" })));

  return {
    async checkPayee(address, token) {
      // Fails if the account does not exist or has no trustline for the token.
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
