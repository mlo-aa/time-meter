// Wallet de Stellar en el navegador (extensión Varial): entrar firmando el reto del servidor
// (SEP-53) y pagar una sesión desde una cuenta G.
import { getNetwork, isConnected, requestAccess, signAuthEntry, signMessage, signTransaction } from "@stellar/freighter-api";
import { PASSPHRASE } from "@maria-protocol/protocol";
import { freighterWallet } from "../../../packages/client/src/wallet.ts";
import { api } from "./ui.tsx";

const failed = (what = "sign in") => new Error(`Varial did not give permission to ${what}.`);

/** Extensión presente, con permiso y en Testnet. Devuelve la cuenta elegida. */
export async function connectFreighter(): Promise<string> {
  // Sin la extensión, pedir acceso no responde nunca: primero se pregunta si está.
  if (!(await isConnected()).isConnected) {
    throw new Error("Varial not found. Install the extension, or use fingerprint or face instead.");
  }
  const access = await requestAccess();
  if (access.error || !access.address) throw failed("connect");
  const net = await getNetwork();
  if (net.error || net.networkPassphrase !== PASSPHRASE) {
    throw new Error(`Varial is not on Testnet (it is on ${net.network || "another network"}). `
      + "Switch Varial to Test Net and try again: Maria only uses test money.");
  }
  return access.address;
}

/** El adaptador de pago: Varial firma abrir el canal y, si hace falta, recuperarlo. */
export const payerWallet = (address: string) => freighterWallet(address, PASSPHRASE, signAuthEntry);

/** Firma una transacción clásica (solo para activar USDC de prueba). */
export async function signWithFreighter(address: string, xdr: string): Promise<string> {
  const signed = await signTransaction(xdr, { networkPassphrase: PASSPHRASE, address });
  if (signed.error || !signed.signedTxXdr) throw failed("sign the transaction");
  return signed.signedTxXdr;
}

export async function signInWithFreighter() {
  const address = await connectFreighter();
  const c = await api<{ challengeId: string; challenge: string }>("/api/auth/challenge", { address });
  const signed = await signMessage(c.challenge, { address, networkPassphrase: PASSPHRASE });
  if (signed.error || !signed.signedMessage) throw failed();
  // Las versiones viejas de la extensión devuelven los bytes en vez de base64.
  const value = signed.signedMessage as string | { data: number[] };
  const signature = typeof value === "string" ? value : btoa(String.fromCharCode(...value.data));
  await api("/api/auth/wallet", { challengeId: c.challengeId, signature });
}
