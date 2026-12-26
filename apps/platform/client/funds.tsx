// Saldo, dirección y dinero de prueba de una wallet. Stellar se carga solo al usarlo.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CopyButton, money, parseUnits, short, useAction } from "./ui.tsx";

const testnet = () => import("../../../web/testnet.ts");

/** El saldo en USDC, que se refresca solo mientras la pestaña está a la vista. */
export function useBalance(address: string | null) {
  const [balance, setBalance] = useState<bigint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      setBalance(parseUnits((await (await testnet()).usdcOf(address)).toFixed(7)));
      setError(null);
    } catch {
      setError("Could not read the balance. Try Refresh.");
    }
  }, [address]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => document.hidden || void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { balance, error, refresh };
}
export type Funds = ReturnType<typeof useBalance>;

export const amount = (balance: bigint | null) => (balance === null ? "…" : `${money(balance)} USDC`);

/** En la barra de la cuenta: saldo y dirección corta, con enlace a la wallet. */
export function WalletChip({ address, funds }: { address: string; funds: Funds }) {
  return (
    <a className="saldo" href="/app/wallet" aria-label={`Your wallet: ${amount(funds.balance)}, ${address}`}>
      <b>{amount(funds.balance)}</b> <span>{short(address)}</span>
    </a>
  );
}

/** Dirección completa, saldo, actualizar y pedir USDC de prueba. */
export function WalletPanel({ address, funds, give, children }: {
  address: string; funds: Funds;
  /** USDC enteros que entrega "Get test USDC". */
  give: number;
  children?: ReactNode;
}) {
  const action = useAction();
  const [added, setAdded] = useState<string | null>(null);
  const get = () => action.run("Getting test USDC… (about 30 seconds)", async () => {
    setAdded(null);
    try {
      await (await testnet()).fundWallet(address, give);
    } catch (error) {
      console.warn(error);
      throw new Error(address.startsWith("G")
        ? "Could not add test USDC. A G… account needs a USDC trustline first."
        : "Could not add test USDC. Try again in a moment.");
    }
    await funds.refresh();
    setAdded(`Added ${give} test USDC.`);
  });
  return (
    <section className="billetera" aria-label="Your wallet">
      <p className="nota">Your balance (Testnet)</p>
      <p className="saldo-grande">{amount(funds.balance)}</p>
      <p className="nota">Your wallet address</p>
      <p className="link direccion">{address}</p>
      <div className="botones">
        <CopyButton text={address} label="Copy address" />
        <button type="button" className="boton claro" onClick={() => void funds.refresh()}>Refresh balance</button>
        <button type="button" className="boton" disabled={!!action.busy} onClick={get}>Get test USDC</button>
      </div>
      <p role="status">{action.busy ?? added}</p>
      {(action.error ?? funds.error) && <p className="aviso" role="alert">{action.error ?? funds.error}</p>}
      {children}
    </section>
  );
}
