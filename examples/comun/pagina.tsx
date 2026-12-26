// Lo que las dos páginas comparten: la wallet con passkey y el USDC de prueba.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { IndexedDBStorage, SmartAccountKit } from "smart-account-kit";
import { createClient, smartAccountWallet, testnetSubmit, type Client } from "@maria-protocol/client";
import { TimeMeter } from "@maria-protocol/react";
import { fundWallet } from "../../web/testnet.ts";

const kit = new SmartAccountKit({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${location.origin}/relayer`,
  // La wallet sobrevive a recargar la página: hace falta para recuperar un depósito.
  storage: new IndexedDBStorage(),
  rpId: location.hostname,
  allowedOrigins: [location.origin],
  webAuthn: (globalThis as { testWebAuthn?: never }).testWebAuthn,
});

export async function api<T>(path: string, method = "GET"): Promise<T> {
  const response = await fetch(path, { method });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message);
  return data;
}

interface Props {
  title: string;
  /** Texto del botón que pide una sesión nueva. */
  action: string;
  /** El cliente se niega a pagar más que esto. */
  maxRatePerHour: string;
  /** Lo propio de cada integración, debajo del medidor. */
  children?: (sessionUrl: string) => ReactNode;
}

function App({ title, action, maxRatePerHour, children }: Props) {
  const storageKey = `${title}:url`;
  const [wallet, setWallet] = useState<string | null>(null);
  const [payee, setPayee] = useState<string | null>(null);
  const [url, setUrl] = useState(() => localStorage.getItem(storageKey));
  const [status, setStatus] = useState("");

  useEffect(() => {
    void kit.connectWallet().then((found) => found && setWallet(found.contractId));
    void api<{ payee: string }>("/api/config").then((c) => setPayee(c.payee));
  }, []);

  const client: Client | null = useMemo(() => wallet && payee ? createClient({
    wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee, maxRatePerHour,
  }) : null, [wallet, payee]);
  const refundSubmit = useMemo(() => testnetSubmit(), []);

  const run = async (label: string, task: () => Promise<void>) => {
    setStatus(label);
    try {
      await task();
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const createWallet = () => run("Creating your wallet and adding 30 test USDC…", async () => {
    const made = await kit.createWallet(title, "test", { autoSubmit: true });
    if (!made.submitResult?.success) throw new Error("Could not create the wallet");
    await fundWallet(made.contractId, 30);
    setWallet(made.contractId);
  });
  const newSession = () => run("Creating the session…", async () => {
    const session = await api<{ url: string }>("/api/sesion", "POST");
    localStorage.setItem(storageKey, session.url);
    setUrl(session.url);
  });

  return (
    <main>
      <h1>{title}</h1>
      <p>Test money on Stellar Testnet, with no real value.</p>
      {!wallet && <button onClick={createWallet}>Create a test wallet</button>}
      {client && <button onClick={newSession}>{action}</button>}
      <p role="status">{status}</p>
      {client && url && (
        <>
          <TimeMeter key={url} client={client} url={url} refundSubmit={refundSubmit} />
          {children?.(url)}
        </>
      )}
    </main>
  );
}

export function mount(props: Props) {
  createRoot(document.getElementById("root")!).render(<App {...props} />);
}
