// La wallet con huella o rostro (smart wallet con passkey). Solo Testnet.
import { IndexedDBStorage, SmartAccountKit } from "smart-account-kit";
import { PASSPHRASE, RPC_URL } from "@time-meter/protocol";
import { api } from "./ui.tsx";

/** Nada secreto: la dirección de la wallet y el id de la passkey de este dispositivo. */
export interface Saved {
  contractId: string;
  credentialId: string;
}
/** Cobrar y pagar usan cuentas distintas aunque sea el mismo dispositivo. */
export type Role = "cobrar" | "pagar";
const keyOf = (role: Role) => `time-meter:wallet:${role}`;
export const saved = (role: Role): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(keyOf(role)) ?? "null");
  } catch {
    return null;
  }
};
const remember = (role: Role, wallet: Saved) => localStorage.setItem(keyOf(role), JSON.stringify(wallet));

let instance: SmartAccountKit | undefined;
export const kit = () => (instance ??= new SmartAccountKit({
  rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${location.origin}/api/relayer`, indexerUrl: false,
  // El registro (público) de cada wallet creada acá: sin él no se puede reconectar sin un indexador.
  storage: new IndexedDBStorage(), rpId: location.hostname, allowedOrigins: [location.origin],
}));

export async function createWallet(role: Role, label: string) {
  const made = await kit().createWallet("Time Meter", label, { autoSubmit: true });
  if (!made.submitResult?.success) {
    throw new Error("No se pudo crear la cuenta en la red. Probá de nuevo en un momento.");
  }
  const wallet = { contractId: made.contractId, credentialId: made.credentialId };
  remember(role, wallet);
  return wallet;
}

/** La cuenta creada en este dispositivo. En otro haría falta un indexador, que hoy no usamos. */
export function existing(role: Role): Saved {
  const known = saved(role);
  if (!known) throw new Error("En este dispositivo no hay una cuenta. Por ahora solo podés entrar desde donde la creaste.");
  return known;
}

/** Deja la wallet guardada lista para firmar. */
export async function connectWallet(role: Role) {
  const known = existing(role);
  if (!(await kit().connectWallet({ ...known }))) throw new Error("No pudimos abrir tu cuenta. Probá de nuevo.");
  return known;
}

const toBytes = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const toText = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** Inicia sesión firmando el reto del servidor con la passkey. */
export async function signIn({ contractId, credentialId }: Saved) {
  const c = await api<{ challengeId: string; challenge: string; rpId: string }>(
    "/api/auth/challenge", { address: contractId });
  const credential = await navigator.credentials.get({ publicKey: {
    challenge: toBytes(c.challenge), rpId: c.rpId, userVerification: "required",
    allowCredentials: [{ type: "public-key", id: toBytes(credentialId) }],
  } }) as PublicKeyCredential;
  const r = credential.response as AuthenticatorAssertionResponse;
  await api("/api/auth/passkey", { challengeId: c.challengeId, response: {
    id: credential.id, rawId: credential.id, type: credential.type, clientExtensionResults: {},
    response: {
      clientDataJSON: toText(r.clientDataJSON), authenticatorData: toText(r.authenticatorData),
      signature: toText(r.signature),
    },
  } });
}
