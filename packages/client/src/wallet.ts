import { authorizeEntry, xdr } from "@stellar/stellar-sdk";

export interface Wallet {
  /** Smart wallet contract (C...) or Stellar account (G...). */
  address: string;
  signAuthEntry(
    entry: xdr.SorobanAuthorizationEntry,
    options: { expiration: number },
  ): Promise<xdr.SorobanAuthorizationEntry>;
}

const countContexts = (node: xdr.SorobanAuthorizedInvocation): number =>
  1 + node.subInvocations.reduce((n, sub) => n + countContexts(sub), 0);

/** Adapter for a `smart-account-kit` already connected to the payer's wallet. */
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
    // The default rule (0) for each authorized context.
    signAuthEntry: (entry, { expiration }) => kit.signAuthEntry(entry, {
      expiration,
      contextRuleIds: Array(countContexts(entry.rootInvocation)).fill(0),
    }),
  };
}

/** The part of `signAuthEntry` from `@stellar/freighter-api` that is used. */
export type FreighterSign = (
  preimage: string,
  options: { networkPassphrase: string; address: string },
) => Promise<{ signedAuthEntry: unknown; signerAddress?: string; error?: unknown }>;

/**
 * Adapter for a G account with Varial. The extension signs the hash of each authorization
 * preimage (opening or recovering the channel); the session key signs the intervals.
 * It receives `signAuthEntry` from `@stellar/freighter-api`, so this package does not depend on it.
 */
export function freighterWallet(address: string, networkPassphrase: string, sign: FreighterSign): Wallet {
  return {
    address,
    signAuthEntry: (entry, { expiration }) => authorizeEntry(entry, async (preimage) => {
      const signed = await sign(preimage.toXdr("base64"), { networkPassphrase, address });
      if (signed.error || !signed.signedAuthEntry) throw new Error("Varial did not sign the authorization.");
      if (signed.signerAddress && signed.signerAddress !== address) {
        throw new Error("Varial is on a different account. Switch back to the one you connected.");
      }
      // Old versions of the extension return bytes instead of base64.
      const value = signed.signedAuthEntry as string | { data?: number[] } | Uint8Array;
      const signature = typeof value === "string" ? Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
        : Uint8Array.from((value as { data?: number[] }).data ?? (value as Uint8Array));
      // `authorizeEntry` checks the signature against this account before using it.
      return { signature, publicKey: address };
    }, expiration, networkPassphrase),
  };
}
