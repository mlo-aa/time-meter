import { authorizeEntry, xdr } from "@stellar/stellar-sdk";

export interface Wallet {
  /** Contrato de la smart wallet (C...) o cuenta de Stellar (G...). */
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

/** La parte de `signAuthEntry` de `@stellar/freighter-api` que se usa. */
export type FreighterSign = (
  preimage: string,
  options: { networkPassphrase: string; address: string },
) => Promise<{ signedAuthEntry: unknown; signerAddress?: string; error?: unknown }>;

/**
 * Adaptador para una cuenta G con Freighter. La extensión firma el hash de la preimagen de cada
 * autorización (abrir el canal o recuperarlo); los intervalos los firma la llave de sesión.
 * Se le pasa `signAuthEntry` de `@stellar/freighter-api`, así este paquete no depende de ella.
 */
export function freighterWallet(address: string, networkPassphrase: string, sign: FreighterSign): Wallet {
  return {
    address,
    signAuthEntry: (entry, { expiration }) => authorizeEntry(entry, async (preimage) => {
      const signed = await sign(preimage.toXdr("base64"), { networkPassphrase, address });
      if (signed.error || !signed.signedAuthEntry) throw new Error("Freighter did not sign the authorization.");
      if (signed.signerAddress && signed.signerAddress !== address) {
        throw new Error("Freighter is on a different account. Switch back to the one you connected.");
      }
      // Las versiones viejas de la extensión devuelven los bytes en vez de base64.
      const value = signed.signedAuthEntry as string | { data?: number[] } | Uint8Array;
      const signature = typeof value === "string" ? Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
        : Uint8Array.from((value as { data?: number[] }).data ?? (value as Uint8Array));
      // `authorizeEntry` comprueba la firma contra esta cuenta antes de usarla.
      return { signature, publicKey: address };
    }, expiration, networkPassphrase),
  };
}
