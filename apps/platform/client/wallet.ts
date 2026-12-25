// La wallet con huella o rostro (smart wallet con passkey). Solo Testnet.
import { IndexedDBStorage, SmartAccountKit, type StoredCredential } from "smart-account-kit";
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

/**
 * El registro de la librería, con respaldo en nuestro servidor. Lo que viene de allá se copia campo
 * por campo y sin `birthConstructorArgsHash`: así la librería no lo da por aprobado, comprueba en
 * la red que la wallet salió de esta passkey y pide una firma nueva.
 */
class Storage extends IndexedDBStorage {
  override async get(credentialId: string): Promise<StoredCredential | null> {
    const local = await super.get(credentialId);
    if (local) return local;
    const birth = await api<StoredCredential>("/api/wallets/lookup", { credentialId }).catch((error) => {
      if (error.status === 404) return null;
      throw error;
    });
    if (!birth) return null;
    const { contractId, birthWasmHash, creationTransactionHash, creationLedger } = birth;
    // Sin llave pública: la librería la saca de la transacción de creación.
    return { credentialId, contractId, birthWasmHash, creationTransactionHash, creationLedger,
      createdAt: Date.now() } as StoredCredential;
  }
}
const storage = new Storage();

/** Guarda en el servidor el nacimiento de la wallet, si este dispositivo lo tiene. Puede reintentar. */
async function register(credentialId: string) {
  const known = await storage.get(credentialId).catch(() => null);
  if (!known?.creationTransactionHash) return;
  await api("/api/wallets", { credentialId, txHash: known.creationTransactionHash })
    .catch((error) => console.warn("No se guardó el registro de la cuenta:", error.message));
}

let instance: SmartAccountKit | undefined;
export const kit = () => (instance ??= new SmartAccountKit({
  rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${location.origin}/api/relayer`, indexerUrl: false,
  storage, rpId: location.hostname, allowedOrigins: [location.origin],
}));

export async function createWallet(role: Role, label: string) {
  // Descubrible: en otro dispositivo, el navegador puede ofrecerla sin saber cuál es.
  const made = await kit().createWallet("Time Meter", label,
    { autoSubmit: true, authenticatorSelection: { residentKey: "required" } });
  if (!made.submitResult?.success) {
    throw new Error("No se pudo crear la cuenta en la red. Probá de nuevo en un momento.");
  }
  const wallet = { contractId: made.contractId, credentialId: made.credentialId };
  remember(role, wallet);
  await register(wallet.credentialId);
  return wallet;
}

/**
 * Deja la wallet lista para firmar. En un dispositivo nuevo pide elegir la passkey: tiene que
 * estar sincronizada (o usarse desde el teléfono), porque sin ella no hay forma de entrar.
 */
export async function connectWallet(role: Role): Promise<Saved> {
  const known = saved(role);
  const done = await kit().connectWallet(known ? { ...known } : { fresh: true }).catch((error) => {
    if (error.name === "NotAllowedError") throw new Error("No se eligió ninguna passkey.");
    if (error.name?.startsWith("Wallet")) {
      console.warn(error.message);
      throw new Error("No pudimos comprobar que esa passkey sea de una cuenta de Time Meter.");
    }
    throw error;
  });
  if (!done) throw new Error("No pudimos abrir tu cuenta. Probá de nuevo.");
  const wallet = { contractId: done.contractId, credentialId: done.credentialId };
  remember(role, wallet);
  await register(wallet.credentialId);
  return wallet;
}

const toBytes = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const toText = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** Inicia sesión firmando el reto del servidor con la passkey. */
export async function signIn({ contractId, credentialId }: Saved) {
  await register(credentialId);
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
