// Registro de nacimiento de las wallets. El navegador solo dice "esta credencial, en esta
// transacción"; todo lo que se guarda sale de la transacción leída de la red.
import { Address, Keypair, StrKey, TransactionBuilder, hash, xdr } from "@stellar/stellar-sdk";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

/** El desplegador compartido (público) con el que smart-account-kit crea las wallets. */
export const DEPLOYER = Keypair.fromRawEd25519Seed(
  Buffer.from(hash(Buffer.from("openzeppelin-smart-account-kit")))).publicKey();

export interface Birth {
  contractId: string;
  birthWasmHash: string;
  creationTransactionHash: string;
  creationLedger: number;
}
export type Transactions = (txHash: string) => Promise<{ envelopeXdr: string; ledger: number } | null>;

const CREDENTIAL = /^[A-Za-z0-9_-]{16,1400}$/;

/** La wallet que esa transacción creó para esa credencial, o null. */
export function birthFrom(
  config: Pick<Config, "passphrase" | "accountWasmHash">, credentialId: string, envelopeXdr: string,
): string | null {
  const parsed = TransactionBuilder.fromXDR(envelopeXdr, config.passphrase);
  const tx = "innerTransaction" in parsed ? parsed.innerTransaction : parsed;
  const salt = Buffer.from(hash(Buffer.from(credentialId, "base64url")));
  for (const op of tx.operations) {
    if (op.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeCreateContractV2") continue;
    const { contractIdPreimage: preimage, executable } = op.func.createContractV2;
    if (preimage.type !== "contractIdPreimageFromAddress" || executable.type !== "contractExecutableWasm") continue;
    if (Address.fromScAddress(preimage.fromAddress.address).toString() !== DEPLOYER) continue;
    if (!salt.equals(Buffer.from(preimage.fromAddress.salt.toXdr()))) continue;
    if (Buffer.from(executable.wasmHash.toXdr()).toString("hex") !== config.accountWasmHash) continue;
    return StrKey.encodeContract(hash(xdr.HashIdPreimage.envelopeTypeContractId(
      new xdr.HashIdPreimageContractId({ networkId: hash(Buffer.from(config.passphrase)), contractIdPreimage: preimage }),
    ).toXdr()));
  }
  return null;
}

export function createWallets(db: Db, config: Config, transactions: Transactions) {
  return {
    async register(body: { credentialId?: unknown; txHash?: unknown }) {
      const credentialId = String(body.credentialId);
      const txHash = String(body.txHash);
      if (!CREDENTIAL.test(credentialId) || !/^[0-9a-f]{64}$/.test(txHash)) {
        throw new HttpError(400, "registro_invalido", "Malformed account data");
      }
      const found = await transactions(txHash);
      const contractId = found && birthFrom(config, credentialId, found.envelopeXdr);
      if (!found || !contractId) {
        throw new HttpError(400, "registro_invalido", "The network does not show that this transaction created the account");
      }
      // Una cuenta se crea una sola vez; solo cambia si la red de prueba se reinicia.
      await db.query(
        `insert into wallet_births (credential_id, contract_id, birth_wasm_hash, creation_tx_hash, creation_ledger)
         values ($1, $2, $3, $4, $5) on conflict (credential_id) do update set
         contract_id = excluded.contract_id, birth_wasm_hash = excluded.birth_wasm_hash,
         creation_tx_hash = excluded.creation_tx_hash, creation_ledger = excluded.creation_ledger`,
        [credentialId, contractId, config.accountWasmHash, txHash, found.ledger]);
    },
    async lookup(body: { credentialId?: unknown }): Promise<Birth> {
      const [row] = await db.query<Birth>(
        `select contract_id as "contractId", birth_wasm_hash as "birthWasmHash",
           creation_tx_hash as "creationTransactionHash", creation_ledger as "creationLedger"
         from wallet_births where credential_id = $1`, [String(body.credentialId)]);
      if (!row) throw new HttpError(404, "sin_registro", "We do not know that account");
      return row;
    },
  };
}
export type Wallets = ReturnType<typeof createWallets>;
