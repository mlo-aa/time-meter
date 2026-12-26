// Lo que el navegador recuerda de una wallet con passkey. Aparte, para leerlo sin cargar Stellar.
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
export const remember = (role: Role, wallet: Saved) => localStorage.setItem(keyOf(role), JSON.stringify(wallet));
