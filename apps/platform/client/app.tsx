// /app: la cuenta del cobrador. Cada pantalla es una ruta.
import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import { isFinal, type State } from "@time-meter/protocol";
import type { SessionView } from "../server/sessions.ts";
import {
  CopyButton, Empty, Failed, Loading, api, clock, date, money, percent, short, txUrl, usdc, useAction, useLoad,
} from "./ui.tsx";

const LABEL: Record<State, string> = {
  created: "Waiting to be opened", funded: "Funded, not started", running: "Running",
  paused: "Paused", closing: "Charging…", settled: "Charged", refunded: "Refunded", expired: "Disabled",
};

const newWallet = () => import("./wallet.ts");
/** A dónde ir después de entrar: solo rutas propias del panel; si no, los cobros. */
const after = () => {
  const back = new URLSearchParams(location.search).get("volver") ?? "";
  return /^\/dashboard(\/[A-Za-z0-9\/-]*)?$/.test(back) ? back : "/app/";
};

function Login() {
  const { busy, error, run } = useAction();
  const dashboard = after().startsWith("/dashboard");
  const title = dashboard ? "Sign in to the dashboard" : "Sign in to charge";
  useEffect(() => {
    if (dashboard) document.title = `${title} · Maria`;
  }, []);
  const enter = (create: boolean) => run(create ? "Creating your account… (up to 30 seconds)" : "Signing in…", async () => {
    const w = await newWallet();
    const wallet = create ? await w.createWallet("cobrar", `Charges ${new Date().toLocaleDateString("en-US")}`) : w.saved("cobrar") ?? await w.connectWallet("cobrar");
    await w.signIn(wallet);
    location.assign(after());
  });
  const freighter = () => run("Waiting for Freighter…", async () => {
    await (await import("./freighter.ts")).signInWithFreighter();
    location.assign(after());
  });
  return (
    <div className="angosto">
      <h1>{title}</h1>
      <p>Your account is a wallet you open with your fingerprint or face. The money arrives there; Maria does not hold it.</p>
      <div className="pila">
        <button type="button" className="boton" disabled={!!busy} onClick={() => enter(true)}>Create my account</button>
        <button type="button" className="boton claro" disabled={!!busy} onClick={() => enter(false)}>I have an account</button>
        <button type="button" className="boton claro" disabled={!!busy} onClick={freighter}>Sign in with Freighter</button>
      </div>
      <p role="status">{busy}</p>
      {error && <p className="aviso" role="alert">{error}</p>}
      {!window.PublicKeyCredential && <p className="aviso">This browser does not support passkeys. Try an up-to-date Chrome or Safari.</p>}
    </div>
  );
}

function Card({ s }: { s: SessionView }) {
  return (
    <li>
      <a className="tarjeta sesion" href={`/app/s/${s.id}`}>
        <span className="pronto">{LABEL[s.state]}</span>
        <strong>{s.name}</strong>
        <span className="monto">{money(BigInt(s.total))} <small>USDC</small></span>
        <span className="nota">{money(BigInt(s.ratePerHour))} USDC per hour · {date(s.createdAt)}</span>
      </a>
    </li>
  );
}

function Home() {
  const { data, error, reload } = useLoad(() => api<SessionView[]>("/api/sessions"), 5000);
  const groups: [string, State[]][] = [
    ["Active", ["running", "paused", "funded", "closing"]],
    ["Pending", ["created"]],
    ["Finished", ["settled", "refunded", "expired"]],
  ];
  return (
    <>
      <div className="encabezado">
        <h1>Your charges</h1>
        <a className="boton" href="/app/nueva">New session</a>
      </div>
      {error && <Failed error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.length === 0 && (
        <Empty title="Create your first session">
          <p>Enter a name and your rate. You get a link and a QR code to share.</p>
        </Empty>
      )}
      {data && groups.map(([title, states]) => {
        const items = data.filter((s) => states.includes(s.state));
        return items.length === 0 ? null : (
          <section key={title} aria-label={title}>
            <h2>{title}</h2>
            <ul className="rejilla">{items.map((s) => <Card key={s.id} s={s} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

function New() {
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run("Creating…", async () => {
      const made = await api<SessionView>("/api/sessions", {
        name: form.get("name"), rate: form.get("rate"),
        minutes: Number(form.get("minutes")), granularitySec: Number(form.get("granularity")),
      });
      location.assign(`/app/s/${made.id}`);
    });
  };
  return (
    <form className="angosto formulario" onSubmit={submit}>
      <h1>New session</h1>
      <label>Name<input name="name" required maxLength={60} placeholder="Calculus tutoring" /></label>
      <label>Hourly rate (USDC)<input name="rate" required inputMode="decimal" pattern="\d{1,6}([.,]\d{1,2})?" placeholder="20.00" /></label>
      <label>Maximum duration (minutes)<input name="minutes" required type="number" min={1} max={480} defaultValue={60} /></label>
      <label>Charge every
        <select name="granularity" defaultValue="60">
          <option value="60">full minute</option>
          <option value="10">10 seconds (for testing)</option>
        </select>
      </label>
      <p className="nota">The payer sets aside at most rate × duration. What is not used goes back.</p>
      <button className="boton" disabled={!!busy}>{busy ?? "Create link"}</button>
      {error && <p className="aviso" role="alert">{error}</p>}
    </form>
  );
}

function Qr({ text }: { text: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    void QRCode.toString(text, { type: "svg", margin: 1, color: { dark: "#17140f", light: "#fffdf7" } }).then(setSvg);
  }, [text]);
  // El SVG lo genera la librería a partir del link; no lleva texto de nadie más.
  return <div className="qr" role="img" aria-label="QR code of the payment link" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function One({ id }: { id: string }) {
  const { data: s, error, reload, setData } = useLoad(() => api<SessionView>(`/api/sessions/${id}`), 3000);
  const action = useAction();
  if (!s) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  const act = (label: string, name: string) =>
    action.run(label, async () => setData(await api<SessionView>(`/api/sessions/${id}/${name}`, {})));
  const final = isFinal(s.state);
  return (
    <div className="dos">
      <section className="taxi" aria-label="Current charge">
        <span className="bandera">{LABEL[s.state]}</span>
        <div className="cifra">{money(BigInt(s.total))}</div>
        <strong>USDC · {clock(s.runningMs)}</strong>
        <dl className="recibo">
          <div><dt>Hourly rate</dt><dd>{money(BigInt(s.ratePerHour))}</dd></div>
          <div><dt>Maximum</dt><dd>{money(BigInt(s.deposit))}</dd></div>
          {s.feeBps > 0 && <div><dt>Fee {percent(s.feeBps)}</dt><dd>{money(BigInt(s.fee))}</dd></div>}
          {final && <div><dt>You receive</dt><dd>{money(BigInt(s.net))}</dd></div>}
          {s.returned && <div><dt>Returned to payer</dt><dd>{money(BigInt(s.returned))}</dd></div>}
        </dl>
      </section>
      <section>
        <h1>{s.name}</h1>
        {error && <Failed error={error} retry={reload} />}
        {s.state === "created" && (
          <>
            <p>Share this link or show the code. Valid for 7 days.</p>
            <Qr text={s.url} />
            <p className="link"><a href={s.url}>{s.url}</a></p>
          </>
        )}
        {s.state === "closing" && <p className="aviso">The charge is being sent. If it fails, it retries on its own.</p>}
        <div className="pila">
          {s.state === "created" && <CopyButton text={s.url} label="Copy link" />}
          {s.state === "running" && <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => act("Pausing…", "pause")}>Pause</button>}
          {s.state === "paused" && s.pauseReason === "payee" && <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => act("Resuming…", "resume")}>Resume</button>}
          {["funded", "running", "paused", "closing"].includes(s.state) && (
            <button type="button" className="boton" disabled={!!action.busy} onClick={() => act("Charging… (a few seconds)", "close")}>
              {s.state === "closing" ? "Retry the charge" : "Stop and charge"}
            </button>
          )}
          {s.state === "created" && <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => act("Disabling…", "close")}>Disable link</button>}
          {final && s.state !== "expired" && <a className="boton" href={`/r/${s.id}`}>View receipt</a>}
        </div>
        <p role="status">{action.busy}</p>
        {action.error && <p className="aviso" role="alert">{action.error}</p>}
        <p><a href="/app/">← Back to your charges</a></p>
      </section>
    </div>
  );
}

function History() {
  const { data, error, reload } = useLoad(() => api<SessionView[]>("/api/sessions"));
  const done = data?.filter((s) => isFinal(s.state));
  return (
    <>
      <div className="encabezado">
        <h1>History</h1>
        {!!done?.length && <a className="boton claro" href="/api/sessions.csv">Download CSV</a>}
      </div>
      {error && <Failed error={error} retry={reload} />}
      {!done && !error && <Loading />}
      {done?.length === 0 && <Empty title="No finished sessions yet"><p>Once you charge one, it shows up here.</p></Empty>}
      {!!done?.length && (
        <div className="tabla">
          <table className="historial">
            <thead><tr><th>Session</th><th>Time</th><th>Total</th><th>Fee</th><th>Transaction</th></tr></thead>
            <tbody>
              {done.map((s) => (
                <tr key={s.id}>
                  <td><a href={`/app/s/${s.id}`}>{s.name}</a><br /><span className="nota">{date(s.createdAt)} · {LABEL[s.state]}</span></td>
                  <td data-label="Time">{clock(s.runningMs)}</td>
                  <td data-label="Total">{usdc(s.total)}</td>
                  <td data-label="Fee">{usdc(s.fee)}</td>
                  <td data-label="Transaction">{s.tx ? <a href={txUrl(s.tx)} target="_blank" rel="noopener noreferrer">{s.tx.slice(0, 8)}…</a> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Account({ children }: { children: React.ReactNode }) {
  const { data, error, reload } = useLoad(async () => {
    const me = await api<{ address: string } | null>("/api/session");
    if (me) return me;
    location.assign(`/app/entrar/?volver=${encodeURIComponent(location.pathname)}`);
    return new Promise<never>(() => {});
  });
  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  return (
    <>
      <nav className="cuenta" aria-label="Your account">
        <a href="/app/">Charges</a>
        <a href="/app/historial">History</a>
        <span title={data.address}>Your wallet: {short(data.address)}</span>
        <button type="button" onClick={async () => {
          await fetch("/api/auth/logout", { method: "POST" });
          location.assign("/app/entrar/");
        }}>Sign out</button>
      </nav>
      {children}
    </>
  );
}

function App() {
  const path = location.pathname.replace(/\/+$/, "");
  if (path === "/app/entrar") return <Login />;
  const one = /^\/app\/s\/([A-Za-z0-9_-]+)$/.exec(path)?.[1];
  const screen = one ? <One id={one} />
    : path === "/app/nueva" ? <New />
    : path === "/app/historial" ? <History />
    : path === "/app" ? <Home />
    : <Empty title="This page does not exist"><a href="/app/">Go to your charges</a></Empty>;
  return <Account>{screen}</Account>;
}

createRoot(document.getElementById("app")!).render(<App />);
