// Acceso con reto de un solo uso: passkey (smart wallet C…) o wallet de Stellar (G…).
import { createHash, randomBytes } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import type { WalletPasskeys } from "./chain.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

export const SESSION_SEC = 7 * 24 * 3600;
const CHALLENGE_SEC = 300;
export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest();
const hashed = (token: string) => sha256(token).toString("hex");
const token = () => randomBytes(32).toString("base64url");
const rejected = () => new HttpError(401, "acceso_rechazado", "No se pudo comprobar la firma");

export interface Account {
  id: string;
  address: string;
  kind: "passkey" | "wallet";
}

export function createAuth(db: Db, config: Config, passkeys: WalletPasskeys) {
  async function challenge(address: string) {
    const passkey = StrKey.isValidContract(address);
    if (!passkey && !StrKey.isValidEd25519PublicKey(address)) {
      throw new HttpError(400, "direccion_invalida", "La dirección no es de Stellar");
    }
    const id = token();
    const expires = new Date(Date.now() + CHALLENGE_SEC * 1000);
    // Passkey: 32 bytes al azar. Wallet: un texto que la persona puede leer antes de firmar.
    const value = passkey ? token() : [
      "Time Meter", `Iniciar sesión en ${config.origin}`, `Cuenta: ${address}`,
      `Nonce: ${token()}`, `Vence: ${expires.toISOString()}`,
    ].join("\n");
    await db.query("delete from auth_challenges where expires_at < now()");
    await db.query("insert into auth_challenges (id, address, value, expires_at) values ($1, $2, $3, $4)",
      [hashed(id), address, value, expires]);
    return { challengeId: id, challenge: value, rpId: config.rpId };
  }

  /** Lo consume al leerlo: un reto sirve para un solo intento, salga bien o mal. */
  async function take(challengeId: unknown) {
    const [row] = await db.query<{ address: string; value: string }>(
      "delete from auth_challenges where id = $1 and expires_at > now() returning address, value",
      [hashed(String(challengeId))]);
    if (!row) throw rejected();
    return row;
  }

  async function open(address: string, kind: Account["kind"]) {
    const session = token();
    const account = await db.tx(async (sql) => {
      const [found] = await sql.query<Account>(
        `insert into accounts (address, kind) values ($1, $2)
         on conflict (address) do update set address = excluded.address returning id, address, kind`,
        [address, kind]);
      await sql.query("insert into web_sessions (token_hash, account_id, expires_at) values ($1, $2, $3)",
        [hashed(session), found.id, new Date(Date.now() + SESSION_SEC * 1000)]);
      return found;
    });
    return { account, token: session };
  }

  return {
    challenge,
    /** Firma SEP-53 (lo que hace `signMessage` de Freighter), en base64. */
    async wallet(body: { challengeId?: unknown; signature?: unknown }) {
      const { address, value } = await take(body.challengeId);
      if (!StrKey.isValidEd25519PublicKey(address)) throw rejected();
      const signature = Buffer.from(String(body.signature), "base64");
      const digest = sha256(`Stellar Signed Message:\n${value}`);
      if (signature.length !== 64 || !Keypair.fromPublicKey(address).verify(digest, signature)) throw rejected();
      return open(address, "wallet");
    },
    async passkey(body: { challengeId?: unknown; response?: any }) {
      const { address, value } = await take(body.challengeId);
      if (!StrKey.isValidContract(address)) throw rejected();
      const found = (await passkeys(address)).find((p) => p.credentialId === body.response?.id);
      if (!found) throw rejected();
      // La llave P-256 en el formato COSE que espera la verificación WebAuthn.
      const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([
        [1, 2], [3, -7], [-1, 1],
        [-2, found.publicKey.slice(1, 33)], [-3, found.publicKey.slice(33, 65)],
      ]));
      const result = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: value,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        requireUserVerification: true,
        credential: { id: found.credentialId, publicKey: cose as Uint8Array<ArrayBuffer>, counter: 0 },
      }).catch(() => null);
      if (!result?.verified) throw rejected();
      return open(address, "passkey");
    },
    async account(session: string | undefined): Promise<Account | null> {
      if (!session) return null;
      const [row] = await db.query<Account>(
        `select a.id, a.address, a.kind from web_sessions s join accounts a on a.id = s.account_id
         where s.token_hash = $1 and s.expires_at > now()`, [hashed(session)]);
      return row ?? null;
    },
    async logout(session: string) {
      await db.query("delete from web_sessions where token_hash = $1", [hashed(session)]);
    },
    isAdmin: (account: Account) => config.adminAddresses.includes(account.address),
  };
}
