// Llaves del servidor, cifradas en la base con una llave maestra que no está en ella.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import type { Db } from "./db.ts";

/** `MASTER_KEY` (32 bytes en base64) o, solo en desarrollo, un archivo local fuera del repo. */
export function masterKey(config: { masterKey?: string; masterKeyFile: string }): Buffer {
  let encoded = config.masterKey;
  if (!encoded) {
    mkdirSync(dirname(config.masterKeyFile), { recursive: true });
    try {
      writeFileSync(config.masterKeyFile, randomBytes(32).toString("base64"), { mode: 0o600, flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    encoded = readFileSync(config.masterKeyFile, "utf8").trim();
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("La llave maestra debe tener 32 bytes en base64");
  return key;
}

/** AES-256-GCM; el nombre va autenticado para que un valor no sirva en otro lugar. */
export function seal(master: Buffer, name: string, plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", master, iv).setAAD(Buffer.from(name));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}
export function unseal(master: Buffer, name: string, box: ReturnType<typeof seal>) {
  const decipher = createDecipheriv("aes-256-gcm", master, Buffer.from(box.iv, "base64"))
    .setAAD(Buffer.from(name)).setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(box.data, "base64")), decipher.final()]).toString("utf8");
}

/** La llave del operador: se crea una vez y se guarda cifrada. */
export async function operatorKey(db: Db, master: Buffer): Promise<Keypair> {
  const name = "platform:operator";
  await db.query("insert into kv (key, value) values ($1, $2::jsonb) on conflict (key) do nothing",
    [name, JSON.stringify(seal(master, name, Keypair.random().secret()))]);
  const [row] = await db.query<{ value: ReturnType<typeof seal> }>("select value from kv where key = $1", [name]);
  return Keypair.fromSecret(unseal(master, name, row.value));
}
