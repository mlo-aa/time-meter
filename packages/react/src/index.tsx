import { useEffect, useRef, useState } from "react";
import type { Client, PendingDeposit, Run, Submit } from "@time-meter/client";
import { isFinal, type Descriptor } from "@time-meter/protocol";
import { type RefundPhase, TimeMeterView } from "./view.tsx";

export { TimeMeterView, type RefundPhase, type ViewProps } from "./view.tsx";

export interface TimeMeterProps {
  /** `createClient(...)`: la wallet del pagador y sus límites. */
  client: Client;
  /** URL de la sesión, la que devuelve `meter.createSession`. */
  url: string;
  /** Quién paga la comisión al recuperar el depósito. En Testnet: `testnetSubmit()`. */
  refundSubmit: Submit;
  /** La sesión terminó (liquidada, reembolsada o vencida). */
  onEnd?: (session: Descriptor) => void;
  className?: string;
}

/** Lo necesario para recuperar el depósito aunque el servidor ya no exista. */
interface Cache {
  session: Descriptor;
  /** Cuándo se puede reclamar (ms desde 1970); 0 = no se ha pedido. */
  refundAt: number;
  /** Depósito enviado que el cobrador no ha confirmado. */
  pending?: PendingDeposit | null;
}

const read = (key: string): Cache | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function TimeMeter({ client, url, refundSubmit, onEnd, className }: TimeMeterProps) {
  const key = `time-meter:ui:${url}`;
  const run = useRef<Run | null>(null);
  const ended = useRef(false);
  const [session, setSession] = useState<Descriptor | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [refundAt, setRefundAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<PendingDeposit | null>(null);

  const attach = (next: Run) => {
    run.current = next;
    setSession(next.session);
  };

  useEffect(() => {
    let cancelled = false;
    let failures = 0;
    let polls = 0;
    ended.current = false;
    run.current = null;
    const cached = read(key);
    setSession(cached?.session ?? null);
    setRefundAt(cached?.refundAt ?? 0);
    setMessage(null);
    setPending(cached?.pending ?? null);

    const get = async (): Promise<Descriptor> => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`The server answered ${response.status}`);
      return response.json();
    };

    void (async () => {
      try {
        const current = await get();
        if (cancelled) return;
        setSession(current);
        // Ya tiene canal: retomar no pide la passkey.
        if (current.state !== "created" && !isFinal(current.state)) {
          const joined = await client.join(url);
          if (cancelled) joined.detach();
          else attach(joined);
        }
      } catch (error) {
        if (!cancelled) setMessage(reason(error));
      }
    })();

    const timer = setInterval(async () => {
      setNow(Date.now());
      if (run.current && !isFinal(run.current.session.state)) setSession(run.current.session);
      // Cada 5 s se comprueba que el cobrador siga ahí.
      if (++polls % 10 !== 0) return;
      try {
        const current = await get();
        if (cancelled) return;
        failures = 0;
        setUnreachable(false);
        setSession(current);
      } catch {
        if (!cancelled && ++failures >= 2) setUnreachable(true);
      }
    }, 500);

    return () => {
      cancelled = true;
      clearInterval(timer);
      run.current?.detach();
    };
  }, [client, url]);

  useEffect(() => {
    if (!session) return;
    const unconfirmed = session.channel ? null : pending;
    if (session.channel || unconfirmed) {
      localStorage.setItem(key, JSON.stringify({ session, refundAt, pending: unconfirmed }));
    }
    if (isFinal(session.state) && !ended.current) {
      ended.current = true;
      onEnd?.(session);
    }
  }, [session, refundAt, pending]);

  const act = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
      if (run.current) setSession(run.current.session);
    } catch (error) {
      setMessage(reason(error));
    } finally {
      setBusy(false);
    }
  };
  const channel = run.current?.channel ?? session?.channel ?? pending?.channel ?? "";
  const running = run.current;

  const refund: RefundPhase = refundAt === 0 ? { step: "idle" } : { step: "waiting", readyAt: refundAt };

  return (
    <TimeMeterView
      className={className}
      session={session}
      runningMs={running ? running.runningMs : session?.runningMs ?? 0}
      total={running ? running.total : BigInt(session?.signedAmount ?? "0")}
      controllable={!!running}
      unreachable={unreachable}
      busy={busy}
      message={message}
      refund={refund}
      now={now}
      pending={!!pending && !session?.channel}
      onDeposit={() => act(async () => attach(await client.join(url, {
        pending,
        // Se escribe ya, por si se recarga antes del siguiente render.
        onPending: (next) => {
          localStorage.setItem(key, JSON.stringify({ session, refundAt: 0, pending: next }));
          setPending(next);
        },
      })))}
      onStart={() => act(() => run.current!.start())}
      onPause={() => act(() => run.current!.pause())}
      onResume={() => act(() => run.current!.resume())}
      onStop={() => act(() => run.current!.stop())}
      onStartRefund={() => act(async () => {
        await client.startRefund(channel, refundSubmit);
        setRefundAt(Date.now() + (session!.refundWaitingPeriod + 1) * 5000);
      })}
      onRefund={() => act(async () => {
        try {
          await client.refund(channel, refundSubmit);
        } catch (error) {
          throw new Error(`The network does not allow the refund yet; try again in a few minutes. (${reason(error).slice(0, 120)})`);
        }
        // Volvió todo el depósito; no hay que esperar a que el servidor lo diga.
        run.current?.detach();
        run.current = null;
        setRefundAt(0);
        setPending(null);
        setSession({ ...session!, state: "refunded", pauseReason: null, signedAmount: "0" });
        setMessage("Deposit returned to your wallet.");
      })}
    />
  );
}
