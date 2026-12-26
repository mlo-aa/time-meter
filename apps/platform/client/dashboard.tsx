// /dashboard: proyectos, llaves, webhooks, sesiones e ingresos de quien integra; y la vista admin.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { isFinal, type State } from "@maria-protocol/protocol";
import type { SessionView } from "../server/sessions.ts";
import {
  Amount, CopyButton, Empty, Failed, Loading, api, clock, date, reason, short, txUrl, usdc, useAction, useLoad,
} from "./ui.tsx";
import { WalletChip, useBalance } from "./funds.tsx";
import { markSignedIn } from "./signedin.ts";

interface Project { id: string; name: string; payee: string; webhookUrl?: string | null }
interface Key { id: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }
interface Delivery {
  id: string; type: string; createdAt: string; attempts: number; deliveredAt: string | null;
  nextAttemptAt: string | null; status: number | null; error: string | null;
}
interface Income { charged: number; volume: string; fees: string; net: string }
interface Totals { sessions: number; charged: number; volume: string; fees: string }

const STATE: Record<State, string> = {
  created: "Unopened", funded: "Funded", running: "Running", paused: "Paused", closing: "Charging",
  settled: "Charged", refunded: "Refunded", expired: "Disabled",
};
const when = (iso: string) => date(Date.parse(iso));

async function remove(path: string) {
  const response = await fetch(path, { method: "DELETE" });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.message ?? "It did not work");
}

/** Algo secreto que el servidor entrega una sola vez. */
function Once({ label, value }: { label: string; value: string }) {
  return (
    <div className="aviso" role="status">
      <p><b>{label}</b> Copy it now: it will not be shown again.</p>
      <p className="link secreto">{value}</p>
      <CopyButton text={value} label="Copy" />
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="vacio">{empty}</p>;
  return (
    <div className="tabla">
      <table className="historial">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} data-label={head[j]}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Projects({ address }: { address: string }) {
  const { data, error, reload } = useLoad(() => api<Project[]>("/api/projects"));
  const action = useAction();
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run("Creating…", async () => {
      const made = await api<Project>("/api/projects", { name: form.get("name"), payee: form.get("payee") });
      location.assign(`/dashboard/p/${made.id}`);
    });
  };
  return (
    <>
      <h1>Your projects</h1>
      {error && <Failed error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.length === 0 && (
        <Empty title="You have no projects yet">
          <p>A project has its own API keys, payee address and webhook.</p>
        </Empty>
      )}
      {!!data?.length && (
        <ul className="rejilla">
          {data.map((p) => (
            <li key={p.id}>
              <a className="tarjeta sesion" href={`/dashboard/p/${p.id}`}>
                <strong>{p.name}</strong><span className="nota">Paid to {short(p.payee)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <form className="angosto formulario bloque" onSubmit={create}>
        <h2>New project</h2>
        <label>Name<input name="name" required maxLength={80} placeholder="My coworking" /></label>
        <label>Payee address<input name="payee" required defaultValue={address} spellCheck={false} /></label>
        <p className="nota">Money from this project's sessions arrives at this address. A G… account needs a USDC trustline.</p>
        <button className="boton" disabled={!!action.busy}>{action.busy ?? "Create project"}</button>
        {action.error && <p className="aviso" role="alert">{action.error}</p>}
      </form>
    </>
  );
}

function Keys({ base }: { base: string }) {
  const { data, error, reload } = useLoad(() => api<Key[]>(`${base}/keys`), 10_000);
  const action = useAction();
  const [made, setMade] = useState<string | null>(null);
  return (
    <section className="bloque" aria-label="API keys">
      <div className="encabezado">
        <h2>API keys</h2>
        <button type="button" className="boton" disabled={!!action.busy} onClick={() => action.run("Creating…", async () => {
          setMade((await api<{ key: string }>(`${base}/keys`, {})).key);
          await reload();
        })}>Create key</button>
      </div>
      {made && <Once label="Your new key." value={made} />}
      {action.error && <p className="aviso" role="alert">{action.error}</p>}
      {error && <Failed error={error} retry={reload} />}
      {data && <Table empty="No keys. Create one to use the API." head={["Key", "Created", "Last used", "Status"]}
        rows={data.map((k) => [
          <code>{k.prefix}…</code>, when(k.created_at), k.last_used_at ? when(k.last_used_at) : "never",
          k.revoked_at ? <span className="estado gris">Revoked</span> : (
            <span className="estado-accion"><span className="estado negro">Active</span><button type="button" className="enlace" onClick={() => {
              if (!confirm("Anything using this key will stop working. Revoke it?")) return;
              void action.run("Revoking…", async () => {
                await remove(`${base}/keys/${k.id}`);
                await reload();
              });
            }}>Revoke</button></span>
          ),
        ])} />}
    </section>
  );
}

function Webhook({ base, url, onChange }: { base: string; url: string | null; onChange: () => Promise<void> }) {
  const action = useAction();
  const [secret, setSecret] = useState<string | null>(null);
  const deliveries = useLoad(() => api<Delivery[]>(`${base}/deliveries`), 5000);
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (url && !confirm("Saving generates a new signing secret. The current one stops working. Continue?")) return;
    void action.run("Saving…", async () => {
      setSecret((await api<{ secret: string }>(`${base}/webhook`, { url: form.get("url") })).secret);
      await onChange();
    });
  };
  return (
    <section className="bloque" aria-label="Webhook">
      <h2>Webhook</h2>
      <p>We send you a signed event for every change in its sessions. <a href="/docs/webhooks/">How to verify the signature</a>.</p>
      <form className="formulario" onSubmit={save} key={url ?? ""}>
        <label>URL<input name="url" type="url" required maxLength={500} defaultValue={url ?? ""} placeholder="https://your-server.com/time-meter" /></label>
        <div className="botones">
          <button className="boton" disabled={!!action.busy}>Save and generate secret</button>
          {url && <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => action.run("Removing…", async () => {
            await remove(`${base}/webhook`);
            setSecret(null);
            await onChange();
          })}>Remove</button>}
        </div>
      </form>
      {secret && <Once label="Signing secret." value={secret} />}
      {action.error && <p className="aviso" role="alert">{action.error}</p>}
      <h3>Recent deliveries</h3>
      {deliveries.error && <Failed error={deliveries.error} retry={deliveries.reload} />}
      {deliveries.data && <Table empty="No events sent yet." head={["Event", "When", "Attempts", "Result"]}
        rows={deliveries.data.map((d) => [
          <code>{d.type}</code>, when(d.createdAt), d.attempts,
          d.deliveredAt ? <span className="estado negro">Delivered ({d.status})</span>
            : d.nextAttemptAt && d.attempts === 0 ? <span className="estado gris">Queued</span>
            : d.nextAttemptAt ? <span className="estado amarillo">{d.error ? `${d.error}. ` : ""}Retrying {when(d.nextAttemptAt)}</span>
              : <span className="estado roja">Failed: {d.error ?? "no webhook"}</span>,
        ])} />}
    </section>
  );
}

const TABS = [["overview", "Overview"], ["keys", "API keys"], ["webhooks", "Webhooks"], ["sessions", "Sessions"], ["quickstart", "Quickstart"]] as const;
type Tab = (typeof TABS)[number][0];

function Sessions({ sessions, empty }: { sessions: SessionView[]; empty: string }) {
  return (
    <Table empty={empty} head={["Session", "Status", "Time", "Total", "Transaction"]}
      rows={sessions.map((s) => [
        <>
          {s.name}<br /><span className="nota">{date(s.createdAt)} · </span>
          {isFinal(s.state) && s.state !== "expired"
            ? <a href={`/r/${s.id}`}>Receipt</a>
            : <a href={s.url}>Payer link ↗</a>}
        </>,
        <span className="bandera" data-state={s.state}>{STATE[s.state]}</span>, clock(s.runningMs), <Amount units={BigInt(s.total)} />,
        s.tx ? <a href={txUrl(s.tx)} target="_blank" rel="noopener noreferrer">{s.tx.slice(0, 8)}…</a> : "-",
      ])} />
  );
}

function Snippet({ title, code }: { title: string; code: string }) {
  return (
    <div className="guia">
      <div className="barra-codigo"><h3>{title}</h3><CopyButton text={code} label="Copy" className="copiar-barra" /></div>
      <pre>{code}</pre>
    </div>
  );
}

/** Lo mínimo para integrar, con la dirección de este sitio ya puesta. */
function Quickstart() {
  const base = `${location.origin}/api/v1`;
  return (
    <section aria-label="Quickstart">
      <p>Keep the key on your server. It never belongs in a browser or a repository.</p>
      <Snippet title="1. Set your key" code={`export MARIA_API_KEY="tm_test_..."`} />
      <Snippet title="2. Create a session" code={`curl ${base}/sessions \\
  -H "authorization: Bearer $MARIA_API_KEY" \\
  -d '{"name":"Meeting room","rate":"6","minutes":60,"granularitySec":60}'`} />
      <p className="nota">The answer includes a <code>url</code>: send it to your customer so they can pay.</p>
      <Snippet title="3. Read it, pause it, charge it" code={`curl ${base}/sessions/SESSION_ID -H "authorization: Bearer $MARIA_API_KEY"
curl -X POST ${base}/sessions/SESSION_ID/pause -H "authorization: Bearer $MARIA_API_KEY"
curl -X POST ${base}/sessions/SESSION_ID/close -H "authorization: Bearer $MARIA_API_KEY"`} />
      <p><a href="/docs/api/">Full API reference</a> · <a href="/docs/webhooks/">Verify webhook signatures</a> · <a href="/docs/react/">React component</a></p>
    </section>
  );
}

function ProjectScreen({ id }: { id: string }) {
  const base = `/api/projects/${encodeURIComponent(id)}`;
  const project = useLoad(() => api<Project>(base));
  const income = useLoad(() => api<Income>(`${base}/income`), 10_000);
  const sessions = useLoad(() => api<SessionView[]>(`${base}/sessions`), 5000);
  const keys = useLoad(() => api<Key[]>(`${base}/keys`), 10_000);
  const [tab, setTab] = useState<Tab>(() => TABS.find(([t]) => t === new URLSearchParams(location.search).get("tab"))?.[0] ?? "overview");
  const open = (next: Tab) => {
    setTab(next);
    history.replaceState(null, "", next === "overview" ? location.pathname : `?tab=${next}`);
  };
  const p = project.data;
  if (!p) return project.error ? <Failed error={project.error} retry={project.reload} /> : <Loading />;
  const tasks: [string, boolean, Tab][] = [
    ["Create an API key", !!keys.data?.some((k) => !k.revoked_at), "keys"],
    ["Add a webhook URL", !!p.webhookUrl, "webhooks"],
    ["Create your first session", !!sessions.data?.length, "quickstart"],
  ];
  return (
    <>
      <h1>{p.name}</h1>
      <p className="nota">Paid to <span className="link">{p.payee}</span></p>
      <div className="pestanas" role="group" aria-label="Project sections">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => open(t)}>{label}</button>
        ))}
      </div>
      {/* Todas quedan montadas: cambiar de pestaña no borra una llave que se muestra una sola vez. */}
      <div hidden={tab !== "overview"}>
        {income.error && <Failed error={income.error} retry={income.reload} />}
        {income.data && (
          <dl className="cifras" aria-label="Income">
            <div><dt>Sessions charged</dt><dd>{income.data.charged}</dd></div>
            <div><dt>Charged</dt><dd>{usdc(income.data.volume)}</dd></div>
            <div><dt>Fee</dt><dd>{usdc(income.data.fees)}</dd></div>
            <div><dt>Received</dt><dd>{usdc(income.data.net)}</dd></div>
          </dl>
        )}
        <h2>Set up your integration</h2>
        <ol className="tareas">
          {tasks.map(([label, done, target]) => (
            <li key={label} data-hecho={done ? "" : undefined}>
              <span>{label}{done && <span className="nota"> · done</span>}</span>
              <button type="button" className="enlace" onClick={() => open(target)}>{done ? "View" : "Set up"}</button>
            </li>
          ))}
        </ol>
      </div>
      <div hidden={tab !== "keys"}><Keys base={base} /></div>
      <div hidden={tab !== "webhooks"}><Webhook base={base} url={p.webhookUrl ?? null} onChange={project.reload} /></div>
      <section hidden={tab !== "sessions"} aria-label="Sessions">
        <h2>Sessions</h2>
        <p className="nota">"Payer link" is the page your customer opens to pay. You manage these sessions with the API.</p>
        {sessions.error && <Failed error={sessions.error} retry={sessions.reload} />}
        {sessions.data && <Sessions sessions={sessions.data} empty="No sessions yet. Create the first one from Quickstart." />}
      </section>
      <div hidden={tab !== "quickstart"}><Quickstart /></div>
    </>
  );
}

function Sidebar({ current, admin }: { current?: string; admin: boolean }) {
  const { data } = useLoad(() => api<Project[]>("/api/projects"));
  const path = location.pathname.replace(/\/+$/, "");
  const at = (here: boolean) => (here ? "page" as const : undefined);
  return (
    <aside aria-label="Developer console">
      <h2>Projects</h2>
      {data?.map((p) => <a key={p.id} href={`/dashboard/p/${p.id}`} aria-current={at(p.id === current)}>{p.name}</a>)}
      <a href="/dashboard/" aria-current={at(path === "/dashboard")}>All projects and new</a>
      <h2>Resources</h2>
      <a href="/docs/api/">API reference</a>
      <a href="/docs/webhooks/">Webhooks guide</a>
      <a href="https://github.com/mlo-aa/maria-protocol">GitHub repo</a>
      {admin && <a href="/dashboard/admin" aria-current={at(path === "/dashboard/admin")}>Admin</a>}
    </aside>
  );
}

function Admin() {
  const { data, error, reload } = useLoad(
    () => api<{ total: Totals; sources: (Totals & { source: string })[]; days: (Totals & { day: string })[] }>("/api/admin/summary"), 15_000);
  if (!data) {
    return error
      ? <><Failed error={error} retry={reload} /><p><a href="/dashboard/">← Back to your projects</a></p></>
      : <Loading />;
  }
  const row = (label: ReactNode, t: Totals) => [label, t.sessions, t.charged, usdc(t.volume), usdc(t.fees)];
  const head = (first: string) => [first, "Sessions", "Charged", "Volume", "Fees"];
  return (
    <>
      <h1>Admin</h1>
      <p className="nota">The whole platform, Testnet only. The fee is the one computed at close.</p>
      <h2>Total</h2>
      <Table head={head("Source")} empty="" rows={[
        ...data.sources.map((s) => row(s.source === "api" ? "API" : "App", s)), row(<b>Total</b>, data.total)]} />
      <h2>Last 30 days</h2>
      <Table head={head("Day (UTC)")} empty="No charges in the last 30 days." rows={data.days.map((d) => row(d.day, d))} />
    </>
  );
}

function App() {
  const me = useLoad(async () => {
    const account = await api<{ address: string; admin: boolean } | null>("/api/session");
    if (account) return account;
    location.assign(`/app/entrar/?volver=${encodeURIComponent(location.pathname)}`);
    return new Promise<never>(() => {});
  });
  if (!me.data) return me.error ? <Failed error={me.error} retry={me.reload} /> : <Loading />;
  return <Dashboard {...me.data} />;
}

function Dashboard({ address, admin }: { address: string; admin: boolean }) {
  const funds = useBalance(address);
  useEffect(markSignedIn, []);
  const path = location.pathname.replace(/\/+$/, "");
  const id = /^\/dashboard\/p\/([0-9a-f-]{36})$/.exec(path)?.[1];
  return (
    <>
      <nav className="cuenta" aria-label="Your account">
        <strong>Developer console</strong>
        <WalletChip address={address} funds={funds} />
        <button type="button" onClick={async () => {
          await fetch("/api/auth/logout", { method: "POST" }).catch((e) => console.warn(reason(e)));
          location.assign("/app/entrar/?volver=/dashboard/");
        }}>Sign out</button>
      </nav>
      <div className="consola">
        <Sidebar current={id} admin={admin} />
        <div>
          {id ? <ProjectScreen id={id} />
            : path === "/dashboard/admin" ? <Admin />
              : path === "/dashboard" ? <Projects address={address} />
                : <Empty title="This page does not exist"><a href="/dashboard/">Go to your projects</a></Empty>}
        </div>
      </div>
    </>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
