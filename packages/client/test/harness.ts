// Cadena simulada. El servidor, el cliente y la verificación de firmas de MPP son los reales.
import { Address, Keypair, StrKey, hash, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Store, createMeter, type Chain, type ChannelInfo, type MeterOptions } from "../../server/src/index.ts";
import { getLatestCommitment } from "@stellar/mpp/channel/server";
import { CHANNEL_WASM_HASH, commitmentBytes } from "../../protocol/src/index.ts";
import { createClient, type ClientChain, type ClientOptions } from "../src/index.ts";

export const channels = new Map<string, ChannelInfo>();
const contractId = (seed: Buffer) => StrKey.encodeContract(hash(seed));

// MPP lee la llave de sesión de la cadena; es lo único que se sustituye de su verificación.
rpc.Server.prototype.getLedgerEntries = async function (...keys: xdr.LedgerKey[]) {
  const key = keys[0] as unknown as { contractData: { contract: xdr.ScAddress } };
  const info = channels.get(Address.fromScAddress(key.contractData.contract).toString())!;
  return {
    latestLedger: 1,
    entries: [{ val: { type: "contractData", contractData: { val: { type: "scvContractInstance", instance: {
      storage: [{
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("CommitmentKey")]),
        val: xdr.ScVal.scvBytes(Buffer.from(info.commitmentKey, "hex")),
      }],
    } } } } }],
  } as never;
};

const argsOf = (func: xdr.HostFunction) => {
  if (func.type !== "hostFunctionTypeCreateContractV2") throw new Error("no es un despliegue");
  return func.createContractV2.constructorArgs;
};

export function fakeChain() {
  const closes: string[] = [];
  const tx = (kind: string) => `${kind}-${closes.push(kind)}`;
  const verify = (channel: string, amount: bigint, signature: Buffer) => {
    const key = Buffer.from(channels.get(channel)!.commitmentKey, "hex");
    const ok = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(key))
      .verify(commitmentBytes(channel, amount), signature);
    if (!ok) throw new Error("firma inválida on-chain");
  };
  const pay = (channel: string, amount: bigint) => {
    const info = channels.get(channel)!;
    info.withdrawn = amount;
    info.balance = 0n;
    info.closeStarted = true;
  };
  const chain: Chain = {
    async checkPayee() {},
    async channelAddress(func) {
      return contractId(Buffer.from(func.toXdr()));
    },
    async deploy(func) {
      const [token, from, key, to, amount, wait, operator, feeBps, feeRecipient] = argsOf(func).map((a) => scValToNative(a));
      channels.set(contractId(Buffer.from(func.toXdr())), {
        wasmHash: CHANNEL_WASM_HASH, token, from, to,
        commitmentKey: Buffer.from(key).toString("hex"), refundWaitingPeriod: wait,
        balance: amount, withdrawn: 0n, closeStarted: false,
        operator, feeBps: Number(feeBps), feeRecipient,
      });
      return "deploy";
    },
    async readChannel(channel) {
      const info = channels.get(channel);
      return info ? { ...info } : null;
    },
    async closeZero(channel, signature) {
      verify(channel, 0n, signature);
      pay(channel, 0n);
      return tx("close-zero");
    },
    async closeLatest(channel, store) {
      const latest = await getLatestCommitment({ store, channel });
      if (!latest) return null;
      verify(channel, latest.amount, Buffer.from(latest.signature));
      pay(channel, latest.amount);
      return tx("close");
    },
  };
  return { chain, closes };
}

/** Lo que devolvería la simulación del RPC: la autorización del pagador. */
export function fakeAuth(op: xdr.Operation) {
  if (op.body.type !== "invokeHostFunction") throw new Error("operación inesperada");
  const func = op.body.invokeHostFunctionOp.hostFunction;
  const args = argsOf(func);
  const [token, from, , , amount] = args.map((a) => scValToNative(a));
  const channel = contractId(Buffer.from(func.toXdr()));
  const call = (contract: string, name: string, callArgs: xdr.ScVal[], subInvocations: xdr.SorobanAuthorizedInvocation[] = []) =>
    new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(contract).toScAddress(), functionName: name, args: callArgs,
        }),
      ),
      subInvocations,
    });
  const transfer = call(token, "transfer", [new Address(from).toScVal(), new Address(channel).toScVal(), args[4]]);
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: new Address(from).toScAddress(), nonce: 1n, signatureExpirationLedger: 0,
      signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(
        (func as unknown as { createContractV2: xdr.CreateContractArgsV2 }).createContractV2,
      ),
      subInvocations: [call(channel, "__constructor", args, [transfer])],
    }),
  });
  return { channel, amount, entry };
}

export function setup(overrides: Partial<MeterOptions> = {}) {
  const clock = { time: 1_000_000 };
  const now = () => clock.time;
  const payee = Keypair.random();
  const funder = contractId(Buffer.from(Keypair.random().rawPublicKey()));
  const fake = fakeChain();
  const store = Store.memory();
  const errors: unknown[] = [];
  const options: MeterOptions = {
    baseUrl: "http://meter.test/time", payee, store, chain: fake.chain, now,
    checkOnChainState: false, onError: (e) => errors.push(e), ...overrides,
  };
  const context = { meter: createMeter(options) };
  const sent: string[] = [];
  const ledger = { now: 1 };
  const http: typeof fetch = async (input, init) => {
    const request = new Request(input as string, init);
    const authorization = request.headers.get("authorization");
    if (authorization) sent.push(authorization);
    return context.meter.handle(request);
  };
  const clientChain: ClientChain = {
    async simulate(op) {
      const func = op.body.type === "invokeHostFunction" ? op.body.invokeHostFunctionOp.hostFunction : null;
      if (func?.type === "hostFunctionTypeInvokeContract") {
        const channel = String(scValToNative(func.invokeContract.args[0]));
        return { result: channels.get(channel)?.balance ?? 0n, auth: [] };
      }
      const { channel, entry } = fakeAuth(op);
      return { result: channel, auth: [entry] };
    },
    latestLedger: async () => ledger.now,
  };
  const storage = new Map<string, string>();
  const clientOptions: ClientOptions = {
    wallet: { address: funder, signAuthEntry: async (entry) => entry },
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) },
    chain: clientChain, fetch: http, now, autoTick: false,
  };
  const create = (maxDurationSec = 3600) => context.meter.createSession({
    payee: payee.publicKey(), ratePerHour: "20.00", granularitySec: 60, maxDurationSec,
  });
  return {
    clock, ledger, payee, funder, fake, errors, sent, http, context, create, clientOptions,
    client: createClient(clientOptions),
    restart: async () => {
      context.meter = createMeter(options);
      await context.meter.recover();
    },
    wait: (seconds: number) => void (clock.time += seconds * 1000),
    chainOf: (channel: string) => channels.get(channel)!,
  };
}
