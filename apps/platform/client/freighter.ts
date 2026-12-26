// Entrar con una wallet de Stellar en el navegador (extensión Freighter). Solo sirve para iniciar
// sesión firmando el reto del servidor (SEP-53); no firma pagos.
import { getNetwork, isConnected, requestAccess, signMessage } from "@stellar/freighter-api";
import { PASSPHRASE } from "@time-meter/protocol";
import { api } from "./ui.tsx";

const failed = () => new Error("Freighter did not give permission to sign in.");

export async function signInWithFreighter() {
  // Sin la extensión, pedir acceso no responde nunca: primero se pregunta si está.
  if (!(await isConnected()).isConnected) {
    throw new Error("Freighter not found. Install it or sign in with fingerprint or face.");
  }
  const access = await requestAccess();
  if (access.error || !access.address) throw failed();
  const net = await getNetwork();
  if (!net.error && net.networkPassphrase && net.networkPassphrase !== PASSPHRASE) {
    throw new Error(`Freighter is not on Testnet (it is on ${net.network || "another network"}). `
      + "Switch Freighter to Test Net and try again: Maria only uses test money.");
  }
  const c = await api<{ challengeId: string; challenge: string }>("/api/auth/challenge", { address: access.address });
  const signed = await signMessage(c.challenge, { address: access.address, networkPassphrase: PASSPHRASE });
  if (signed.error || !signed.signedMessage) throw failed();
  // Las versiones viejas de la extensión devuelven los bytes en vez de base64.
  const value = signed.signedMessage as string | { data: number[] };
  const signature = typeof value === "string" ? value : btoa(String.fromCharCode(...value.data));
  await api("/api/auth/wallet", { challengeId: c.challengeId, signature });
}
