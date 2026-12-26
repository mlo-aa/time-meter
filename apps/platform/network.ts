// El único lugar de la plataforma con los datos de la red. Solo Testnet: para mainnet hay que
// completar lo que falta para mainnet. RPC, passphrase y USDC vienen del protocolo.
export { PASSPHRASE, RPC_URL, USDC_CONTRACT } from "@maria-protocol/protocol";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
/** Solo existe en Testnet: funda la cuenta del operador. */
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
/** Relayer público de Testnet para crear wallets; no admite llamadas desde un navegador. */
export const RELAYER_URL = "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev";
/** Código de las smart wallets y del verificador de passkeys que acepta la plataforma. */
export const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
export const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
