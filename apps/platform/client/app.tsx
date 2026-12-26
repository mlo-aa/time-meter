// /app: la cuenta del cobrador. Cada pantalla es una ruta.
import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import { depositFor, isFinal, type State } from "@maria-protocol/protocol";
import type { SessionView } from "../server/sessions.ts";
import {
  Amount, CopyButton, Empty, Failed, Loading, api, billed, clock, date, FULL_ONLY, parseUnits, percent, short, txUrl, usdc, useAction, useLoad,
} from "./ui.tsx";
import { WalletChip, WalletPanel, useBalance, type Funds } from "./funds.tsx";
import { saved } from "./saved.ts";
import { markSignedIn } from "./signedin.ts";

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
  const [nuevo, setNuevo] = useState(false);
  const title = nuevo ? "Create your account" : dashboard ? "Sign in to the dashboard" : "Welcome back!";
  useEffect(() => {
    document.title = dashboard ? "Sign in to the dashboard · Maria" : "Sign in · Maria";
  }, []);
  // Si el diálogo de la passkey no se abre solo (Safari en iOS), se completa con otro toque.
  const [finish, setFinish] = useState<{ sign: () => Promise<void> } | null>(null);
  // Se baja antes del toque, para no meter una espera entre el toque y la passkey.
  useEffect(() => void newWallet(), []);
  const signInWith = async (wallet: { contractId: string; credentialId: string }) => {
    const w = await newWallet();
    try {
      await (await w.prepareSignIn(wallet))();
    } catch (error) {
      setFinish({ sign: await w.prepareSignIn(wallet) });
      throw error;
    }
    location.assign(after());
  };
  const enter = (create: boolean) => {
    if (create && saved("cobrar") &&
        !confirm("This browser already has a Maria passkey account. Create a new, separate wallet anyway?")) return;
    setFinish(null);
    void run(create ? "Creating your account… (up to 30 seconds)" : "Signing in…", async () => {
      const w = await newWallet();
      await signInWith(create
        ? await w.createWallet("cobrar", `Charges ${new Date().toLocaleDateString("en-US")}`)
        : w.saved("cobrar") ?? await w.connectWallet("cobrar"));
    });
  };
  const finishSignIn = () => run("Signing in…", async () => {
    try {
      await finish!.sign();
    } catch (error) {
      setFinish(null);
      throw error;
    }
    location.assign(after());
  });
  const freighter = () => run("Waiting for Varial…", async () => {
    await (await import("./freighter.ts")).signInWithFreighter();
    location.assign(after());
  });
  return (
    <div className="acceso">
      <section className="lado">
        <img className="isotipo" src="/maria-isotype.svg" alt="" width="40" height="40" />
        <h1>{title}</h1>
        <p className="sub">Your wallet opens with your fingerprint or face. The money arrives there; Maria does not hold it.</p>
        <div className="pila">
          {nuevo
            ? <button type="button" className="boton rojo-lleno" disabled={!!busy} onClick={() => enter(true)}>Create my account</button>
            : <button type="button" className="boton rojo-lleno" disabled={!!busy} onClick={() => enter(false)}>Sign in with passkey</button>}
          <span className="o">or</span>
          <button type="button" className="boton claro" disabled={!!busy} onClick={freighter}>
            {nuevo ? "Sign up with Varial" : "Sign in with Varial"}
          </button>
        </div>
        {finish && (
          <div className="aviso">
            <p>One more step: confirm with your passkey to finish signing in.</p>
            <button type="button" className="boton" disabled={!!busy} onClick={finishSignIn}>Finish signing in</button>
          </div>
        )}
        <p role="status">{busy}</p>
        {error && <p className="aviso" role="alert">{error}</p>}
        {!window.PublicKeyCredential && <p className="aviso">This browser does not support passkeys. Try an up-to-date Chrome or Safari.</p>}
        <p className="cambiar">
          {nuevo ? "Already have an account? " : "Don’t have an account? "}
          <button type="button" className="enlace" disabled={!!busy} onClick={() => { setNuevo(!nuevo); setFinish(null); }}>
            {nuevo ? "Log in" : "Sign up"}
          </button>
        </p>
        <p className="ayuda"><a href="/#faq">FAQ</a><a href="/docs/">Docs</a></p>
      </section>
      <div className="arte" aria-hidden="true" />
    </div>
  );
}

function Card({ s }: { s: SessionView }) {
  return (
    <li>
      <a className="tarjeta sesion" href={`/app/s/${s.id}`}>
        <span className="bandera" data-state={s.state}>{LABEL[s.state]}</span>
        <strong>{s.name}</strong>
        <span className="monto"><Amount units={BigInt(s.total)} unit="" /> <small>USDC</small></span>
        <span className="nota pie-tarjeta"><Amount units={BigInt(s.ratePerHour)} /> per hour · {date(s.createdAt)}</span>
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
  const [terms, setTerms] = useState({ rate: "", minutes: 60, granularity: 60 });
  let max: bigint | null = null;
  try {
    max = depositFor({
      ratePerHour: parseUnits(terms.rate.replace(",", ".")),
      maxDurationSec: terms.minutes * 60, granularitySec: terms.granularity,
    });
  } catch {
    // Mientras se escribe todavía no hay un monto.
  }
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
    <form className="angosto formulario tarjeta" onSubmit={submit} onInput={(event) => {
      const form = new FormData(event.currentTarget);
      setTerms({
        rate: String(form.get("rate")), minutes: Number(form.get("minutes")),
        granularity: Number(form.get("granularity")),
      });
    }}>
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
      <div className="resumen" aria-live="polite">
        <span>Maximum the payer sets aside</span>
        <b>{max && max > 0n ? <Amount units={max} /> : "... USDC"}</b>
        <small>Rate × duration. What is not used goes back.</small>
      </div>
      <button className="boton" disabled={!!busy}>{busy ?? "Create link"}</button>
      {error && <p className="aviso" role="alert">{error}</p>}
    </form>
  );
}

function Qr({ text, label = "QR code of the payment link" }: { text: string; label?: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    void QRCode.toString(text, { type: "svg", margin: 1, color: { dark: "#000000", light: "#ffffff" } }).then(setSvg);
  }, [text]);
  // El SVG lo genera la librería a partir del link; no lleva texto de nadie más.
  return <div className="qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function One({ id }: { id: string }) {
  const { data: s, error, reload, setData } = useLoad(() => api<SessionView>(`/api/sessions/${id}`), 3000);
  const action = useAction();
  if (!s) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  const act = (label: string, name: string) =>
    action.run(label, async () => setData(await api<SessionView>(`/api/sessions/${id}/${name}`, {})));
  const final = isFinal(s.state);
  const used = BigInt(s.deposit) > 0n ? Number((BigInt(s.total) * 1000n) / BigInt(s.deposit)) / 10 : 0;
  return (
    <div className="dos">
      <section className="taxi" aria-label="Current charge">
        <div className="fila">
          <span className="bandera" data-state={s.state}>{LABEL[s.state]}</span>
          <span className="mono" aria-label="Elapsed time">{clock(s.runningMs)}</span>
        </div>
        <div className="cifra"><Amount units={BigInt(s.total)} unit="" /> <small>USDC</small></div>
        <div className="puntos" role="progressbar" aria-label="Share of the maximum used"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)}>
          {Array.from({ length: 28 }, (_, i) => <i key={i} data-on={i < Math.ceil((used / 100) * 28) ? "" : undefined} />)}
        </div>
        <dl className="recibo">
          <div><dt>Hourly rate</dt><dd><Amount units={BigInt(s.ratePerHour)} /></dd></div>
          <div><dt>Maximum</dt><dd><Amount units={BigInt(s.deposit)} /></dd></div>
          {s.feeBps > 0 && <div><dt>Fee {percent(s.feeBps)}</dt><dd><Amount units={BigInt(s.fee)} /></dd></div>}
          {final && <div><dt>You receive</dt><dd><Amount units={BigInt(s.net)} /></dd></div>}
          {s.returned && <div><dt>Returned to payer</dt><dd><Amount units={BigInt(s.returned)} /></dd></div>}
          {final && <div><dt>Time</dt><dd>{billed(s.intervals, s.runningMs)}</dd></div>}
        </dl>
        {final && <p className="nota">{FULL_ONLY}</p>}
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
        {s.state === "funded" && <p className="aviso">The payer deposited but hasn't started yet. Stopping now returns their deposit.</p>}
        {s.state === "paused" && s.pauseReason !== "payee" && (
          <p className="aviso">
            {s.pauseReason === "missed_heartbeat" ? "Paused because the payer's browser stopped signing."
              : s.pauseReason === "server_restart" ? "Paused because the server restarted."
              : "Paused by the payer."} Only the payer can resume.
          </p>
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
                  <td><a href={`/app/s/${s.id}`}>{s.name}</a><br /><span className="nota">{date(s.createdAt)} · </span><span className="bandera" data-state={s.state}>{LABEL[s.state]}</span></td>
                  <td data-label="Time">{clock(s.runningMs)}</td>
                  <td data-label="Total">{usdc(s.total)}</td>
                  <td data-label="Fee">{usdc(s.fee)}</td>
                  <td data-label="Transaction">{s.tx ? <a href={txUrl(s.tx)} target="_blank" rel="noopener noreferrer">{s.tx.slice(0, 8)}…</a> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Wallet({ address, funds }: { address: string; funds: Funds }) {
  const passkey = address.startsWith("C");
  return (
    <div className="angosto">
      <h1>Wallet</h1>
      <WalletPanel address={address} funds={funds} give={10}>
        <h2>Deposit address</h2>
        <p>Send Testnet USDC to the address above, or scan this code.</p>
        <Qr text={address} label="QR code of your wallet address" />
        <p><a href={`https://stellar.expert/explorer/testnet/${passkey ? "contract" : "account"}/${address}`}
          target="_blank" rel="noopener noreferrer">View on stellar.expert (Testnet) ↗</a></p>
        {passkey && <p className="nota">Direct withdrawals from passkey wallets are coming soon.</p>}
      </WalletPanel>
    </div>
  );
}

function Account({ children }: { children: (address: string, funds: Funds) => React.ReactNode }) {
  const { data, error, reload } = useLoad(async () => {
    const me = await api<{ address: string } | null>("/api/session");
    if (me) return me;
    location.assign(`/app/entrar/?volver=${encodeURIComponent(location.pathname)}`);
    return new Promise<never>(() => {});
  });
  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  return <SignedIn address={data.address}>{children}</SignedIn>;
}

function SignedIn({ address, children }: { address: string; children: (address: string, funds: Funds) => React.ReactNode }) {
  const funds = useBalance(address);
  useEffect(markSignedIn, []);
  const path = location.pathname.replace(/\/+$/, "");
  const tab = path === "/app/historial" || path === "/app/wallet" ? path : "/app";
  const current = (here: string) => (tab === here ? "page" as const : undefined);
  return (
    <>
      <nav className="cuenta" aria-label="Your account">
        <div className="secciones">
          <a href="/app/" aria-current={current("/app")}>Charges</a>
          <a href="/app/historial" aria-current={current("/app/historial")}>History</a>
          <a href="/app/wallet" aria-current={current("/app/wallet")}>Wallet</a>
        </div>
        <WalletChip address={address} funds={funds} />
        <button type="button" onClick={async () => {
          await fetch("/api/auth/logout", { method: "POST" });
          location.assign("/app/entrar/");
        }}>Sign out</button>
      </nav>
      {children(address, funds)}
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
  return (
    <Account>
      {(address, funds) => (path === "/app/wallet" ? <Wallet address={address} funds={funds} /> : screen)}
    </Account>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
