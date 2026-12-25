// Lee de la red qué passkeys pueden firmar por una smart wallet. El navegador no se lo dice al
// servidor: el servidor lo comprueba.
import {
  Account, Address, BASE_FEE, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import type { Config } from "./config.ts";
import type { Transactions } from "./wallets.ts";

export interface Passkey {
  credentialId: string;
  publicKey: Uint8Array;
}
export type WalletPasskeys = (address: string) => Promise<Passkey[]>;

export function stellarPasskeys(config: Config): WalletPasskeys {
  const server = new rpc.Server(config.rpcUrl);
  return async (address) => {
    // El código de la wallet tiene que ser el conocido: otro contrato podría mentir sobre sus llaves.
    const response = await server.getLedgerEntries(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
      contract: new Address(address).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    })));
    const entry = response.entries[0]?.val;
    if (entry?.type !== "contractData" || entry.contractData.val.type !== "scvContractInstance") return [];
    const executable = entry.contractData.val.instance.executable;
    if (executable.type !== "contractExecutableWasm" ||
        Buffer.from(executable.wasmHash.toXdr()).toString("hex") !== config.accountWasmHash) return [];

    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
      fee: BASE_FEE, networkPassphrase: config.passphrase,
    }).addOperation(new Contract(address).call("get_context_rule", nativeToScVal(0, { type: "u32" })))
      .setTimeout(30).build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) return [];
    const rule = scValToNative(sim.result!.retval) as { signers: unknown[][] };
    return rule.signers.flatMap(([tag, verifier, data]) => {
      // key_data = llave pública P-256 (65 bytes) seguida del id de la credencial.
      if (tag !== "External" || verifier !== config.webauthnVerifier) return [];
      const bytes = data as Uint8Array;
      if (bytes.length <= 65 || bytes[0] !== 4) return [];
      return [{ publicKey: bytes.slice(0, 65), credentialId: Buffer.from(bytes.slice(65)).toString("base64url") }];
    });
  };
}

/** Una transacción exitosa: del RPC o, pasada su retención, del historial de Horizon. */
export function stellarTransactions(config: Config): Transactions {
  const server = new rpc.Server(config.rpcUrl);
  return async (txHash) => {
    const found = await server.getTransaction(txHash);
    if (found.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { envelopeXdr: found.envelopeXdr.toXDR("base64"), ledger: found.ledger };
    }
    if (found.status === rpc.Api.GetTransactionStatus.FAILED) return null;
    const response = await fetch(`${config.horizonUrl}/transactions/${txHash}`);
    if (!response.ok) return null;
    const old = await response.json() as { successful: boolean; envelope_xdr: string; ledger: number };
    return old.successful ? { envelopeXdr: old.envelope_xdr, ledger: old.ledger } : null;
  };
}
