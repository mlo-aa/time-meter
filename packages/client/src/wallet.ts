import { xdr } from "@stellar/stellar-sdk";

export interface Wallet {
  /** Contrato de la smart wallet (C...). */
  address: string;
  signAuthEntry(
    entry: xdr.SorobanAuthorizationEntry,
    options: { expiration: number },
  ): Promise<xdr.SorobanAuthorizationEntry>;
}

const countContexts = (node: xdr.SorobanAuthorizedInvocation): number =>
  1 + node.subInvocations.reduce((n, sub) => n + countContexts(sub), 0);

/** Adaptador para `smart-account-kit` ya conectado a la wallet del pagador. */
export function smartAccountWallet(kit: {
  contractId?: string;
  signAuthEntry(
    entry: xdr.SorobanAuthorizationEntry,
    options: { contextRuleIds: number[]; expiration: number },
  ): Promise<xdr.SorobanAuthorizationEntry>;
}): Wallet {
  if (!kit.contractId) throw new Error("The wallet is not connected");
  return {
    address: kit.contractId,
    // La regla por defecto (0) para cada contexto autorizado.
    signAuthEntry: (entry, { expiration }) => kit.signAuthEntry(entry, {
      expiration,
      contextRuleIds: Array(countContexts(entry.rootInvocation)).fill(0),
    }),
  };
}
