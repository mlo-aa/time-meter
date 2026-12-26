// Piezas compartidas por las pantallas: pedidos, estados de carga/error y montos.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { parseUnits } from "@maria-protocol/protocol";
import { Amount, clock, money, moneyDisplay } from "../../../packages/react/src/view.tsx";

export { Amount, clock, money, moneyDisplay };

export const billed = (intervals: number, runningMs: number) =>
  `${intervals} completed ${intervals === 1 ? "interval" : "intervals"}\u00a0·\u00a0${clock(runningMs)}`;
export const FULL_ONLY = "Only full signed intervals are charged.";
export const usdc = (units: string) => <Amount units={BigInt(units)} />;
export const percent = (bps: number) => `${(bps / 100).toLocaleString("en-US")}%`;
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-6)}`;
export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const date = (ms: number) => new Date(ms).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
export { parseUnits };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, body && { method: "POST", body: JSON.stringify(body) })
    .catch(() => {
      throw new ApiError(0, "No connection. Check your internet and try again.");
    });
  const data = await response.json().catch(() => null);
  if (response.status === 401 && !path.startsWith("/api/auth")) {
    // Después de entrar se vuelve a donde estaba.
    location.assign(`/app/entrar/?volver=${encodeURIComponent(location.pathname)}`);
    return new Promise<T>(() => {});
  }
  if (!response.ok) throw new ApiError(response.status, data?.message ?? `The server answered ${response.status}`);
  return data as T;
}

/** Carga y, con `everyMs`, vuelve a pedir; conserva lo último si un intento falla. */
export function useLoad<T>(load: () => Promise<T>, everyMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await load());
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, []);
  useEffect(() => {
    void reload();
    if (!everyMs) return;
    // En una pestaña oculta no se consulta.
    const refresh = () => document.hidden || void reload();
    const timer = setInterval(refresh, everyMs);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);
  return { data, error, reload, setData };
}

export const Loading = () => <p className="cargando" role="status">Loading…</p>;

export function Failed(p: { error: Error; retry?: () => void }) {
  // Sin permiso o no existe: repetir no cambia nada.
  const final = p.error instanceof ApiError && (p.error.status === 403 || p.error.status === 404);
  return (
    <div className="aviso" role="alert">
      <p>{p.error.message}</p>
      {p.retry && !final && <button type="button" className="boton claro" onClick={p.retry}>Try again</button>}
    </div>
  );
}

export function Empty(p: { title: string; children?: ReactNode }) {
  return <div className="vacio"><h2>{p.title}</h2>{p.children}</div>;
}

/** Ejecuta una acción mostrando que está en curso y el error si falla. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (label: string, task: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await task();
    } catch (e) {
      // Cancelar la huella no es un error que valga la pena asustar.
      setError((e as Error).name === "NotAllowedError" ? "Confirmation was cancelled. Try again." : reason(e));
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, run };
}

export function CopyButton(p: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={p.className ?? "boton claro"} onClick={async () => {
      await navigator.clipboard.writeText(p.text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }}>{done ? "Copied" : p.label}</button>
  );
}
