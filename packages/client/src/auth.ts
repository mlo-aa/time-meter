// Before asking for the passkey, check that only the expected calls get authorized.
import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";

export interface Expected {
  funder: string;
  channel: string;
  token: string;
  deposit: bigint;
}

export function assertDeployAuth(entries: xdr.SorobanAuthorizationEntry[], expected: Expected): void {
  const fail = () => {
    throw new Error("The requested authorization does not match opening this channel; not signing");
  };
  if (entries.length !== 1) fail();
  const entry = entries[0];
  const credentials = entry.credentials;
  if (credentials.type === "sorobanCredentialsSourceAccount") fail();
  const address =
    credentials.type === "sorobanCredentialsAddress" ? credentials.address.address
    : credentials.type === "sorobanCredentialsAddressV2" ? credentials.addressV2.address
    : fail();
  if (Address.fromScAddress(address as xdr.ScAddress).toString() !== expected.funder) fail();

  let deposits = 0;
  const walk = (node: xdr.SorobanAuthorizedInvocation, depth: number) => {
    const fn = node.function;
    if (depth === 0) {
      if (fn.type !== "sorobanAuthorizedFunctionTypeCreateContractV2HostFn") fail();
    } else {
      if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") return fail();
      const call = fn.contractFn;
      const contract = Address.fromScAddress(call.contractAddress).toString();
      const name = call.functionName.toString();
      const isConstructor = contract === expected.channel && name === "__constructor";
      const args = call.args.map((a) => scValToNative(a));
      const isDeposit = contract === expected.token && name === "transfer" &&
        args[0] === expected.funder && args[1] === expected.channel && args[2] === expected.deposit;
      if (isDeposit) deposits++;
      if ((!isConstructor && !isDeposit) || deposits > 1) fail();
    }
    node.subInvocations.forEach((sub) => walk(sub, depth + 1));
  };
  walk(entry.rootInvocation, 0);
}

/** Recovering the deposit authorizes only `close_start` or `refund` on the channel, nothing else. */
export function assertReclaimAuth(
  entries: xdr.SorobanAuthorizationEntry[], channel: string, step: string,
): void {
  for (const { rootInvocation } of entries) {
    const fn = rootInvocation.function;
    if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn" || rootInvocation.subInvocations.length ||
        Address.fromScAddress(fn.contractFn.contractAddress).toString() !== channel ||
        fn.contractFn.functionName.toString() !== step) {
      throw new Error("Unexpected authorization; not signing");
    }
  }
}
