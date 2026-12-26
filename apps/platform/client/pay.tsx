// /s/:id (quien paga) y /r/:id (recibo). Sin cuenta: el link es la llave.
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { isFinal, type Descriptor } from "@maria-protocol/protocol";
import type { SessionView } from "../server/sessions.ts";
import {
  Amount, CopyButton, Empty, Failed, FULL_ONLY, Loading, api, billed, date, money, parseUnits, percent, short, txUrl, usdc,
  useAction, useLoad,
} from "./ui.tsx";
import { WalletPanel, useBalance } from "./funds.tsx";
import { saved } from "./saved.ts";
import { checkSignedIn } from "./signedin.ts";
import { connectFreighter, payerWallet, signWithFreighter } from "./freighter.ts";

void checkSignedIn();

const path = location.pathname.replace(/\/+$/, "");
const id = path.split("/")[2] ?? "";
/** La cuenta de Varial con la que esta pestaña paga esta sesión. */
const freighterKey = `freighter-payer:${id}`;
const NOTE = "Passkeys and Varial both sign once to open the channel; then each "
  + "interval is signed automatically, with no wallet pop-ups.";

const Missing = () => (
  <Empty title="This link does not exist"><p>Ask whoever is charging you for a new one.</p></Empty>
);

/** La wallet, el saldo y el taxímetro. Se carga aparte porque pesa. */
async function payTools() {
  const [wallet, sdk, react, testnet] = await Promise.all([
    import("./wallet.ts"), import("../../../packages/client/src/index.ts"),
    import("../../../packages/react/src/index.tsx"), import("../../../web/testnet.ts"),
  ]);
  return { wallet, sdk, react, testnet };
}
type Tools = Awaited<ReturnType<typeof payTools>>;

function Meter({ s, tools, address, onEnd }: {
  s: SessionView; tools: Tools; address: string; onEnd: (d: Descriptor) => void;
}) {
  const { sdk, react, wallet } = tools;
  // Los límites son lo que esta persona vio en pantalla: el SDK rechaza otra cosa.
  const client = useMemo(() => sdk.createClient({
    wallet: address.startsWith("G") ? payerWallet(address) : sdk.smartAccountWallet(wallet.kit()), storage: sessionStorage, expectedPayee: s.payee,
    maxRatePerHour: money(BigInt(s.ratePerHour)), maxFeeBps: s.feeBps,
  }), [address]);
  const submit = useMemo(() => sdk.testnetSubmit(), []);
  return <react.TimeMeter client={client} url={`${location.origin}/time/s/${s.id}`} refundSubmit={submit} onEnd={onEnd} className="pago" />;
}

function Pay() {
  const { data: s, error, reload } = useLoad(() => api<SessionView>(`/api/public/sessions/${id}`), 5000);
  const action = useAction();
  const [tools, setTools] = useState<Tools | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const funds = useBalance(address);
  const balance = funds.balance;
  // Una vez montado, el taxímetro se queda: apartar baja el saldo y no debe quitarlo de la pantalla.
  const metering = useRef(false);

  const load = async () => {
    const t = tools ?? await payTools();
    setTools(t);
    return t;
  };
  // Quien ya apartó desde esta pestaña vuelve directo al taxímetro, sin pedir la huella.
  const started = !!s && s.state !== "created" && !!sessionStorage.getItem(`time-meter:${id}`);
  useEffect(() => {
    if (!started || address) return;
    void action.run("Resuming…", async () => {
      const t = await load();
      const extension = sessionStorage.getItem(freighterKey);
      if (extension) {
        const current = await connectFreighter();
        if (current !== extension) throw new Error("Varial is on a different account. Switch back and reload.");
        return setAddress(current);
      }
      if (!t.wallet.saved("pagar")) return;
      setAddress((await t.wallet.connectWallet("pagar")).contractId);
    });
  }, [started]);
  // Se baja antes del toque: Safari en iOS solo abre la passkey si no hay esperas en el medio.
  const waiting = !!s && !isFinal(s.state) && !address;
  useEffect(() => {
    if (waiting) void load();
  }, [waiting]);

  if (!s) {
    if (error && (error as { status?: number }).status === 404) return <Missing />;
    return error ? <Failed error={error} retry={reload} /> : <Loading />;
  }
  // La passkey de quien paga o, si no es quien cobra esta sesión, la de cobros de este navegador.
  const mine = saved("cobrar");
  const known = saved("pagar") ?? (mine && mine.contractId !== s.payee ? mine : null);
  const open = (how: "create" | "connect" | "known") => {
    if (how === "create" && known &&
        !confirm("This browser already has a passkey wallet. Create a new, separate one anyway?")) return;
    void action.run(how === "create" ? "Creating your account… (up to 30 seconds)" : "Opening your account…", async () => {
      const t = await load();
      if (how === "known" && !saved("pagar")) t.wallet.adopt("pagar", known!);
      const wallet = how === "create"
        ? await t.wallet.createWallet("pagar", `Payments ${new Date().toLocaleDateString("en-US")}`)
        : await t.wallet.connectWallet("pagar");
      setAddress(wallet.contractId);
    });
  };
  const openFreighter = () => void action.run("Waiting for Varial…", async () => {
    await load();
    const current = await connectFreighter();
    sessionStorage.setItem(freighterKey, current);
    setAddress(current);
  });
  const extensionButton = (label: string) => (
    <button type="button" className="boton claro" disabled={!!action.busy} onClick={openFreighter}>{label}</button>
  );
  const need = BigInt(s.deposit);
  const final = isFinal(s.state);
  if (address && tools && balance !== null && (s.state !== "created" || balance >= need)) metering.current = true;

  return (
    <div className="angosto">
      <section className="tarjeta condiciones" aria-label="Payment terms">
      <p className="nota">You are being charged by</p>
      <h1>{s.name}</h1>
      <p className="nota">Receiving wallet: <span className="mono" title={s.payee}>{short(s.payee)}</span></p>
      <dl className="recibo puntada">
        <div><dt>Hourly rate</dt><dd>{usdc(s.ratePerHour)}</dd></div>
        <div><dt>Most you set aside</dt><dd>{usdc(s.deposit)}</dd></div>
        <div><dt>Maximum duration</dt><dd>{Math.round(s.maxDurationSec / 60)} min</dd></div>
        <div><dt>Fee</dt><dd>{percent(s.feeBps)}</dd></div>
      </dl>
      <p className="nota">
        The fee comes out of what the payee receives: you pay only for the time used, in
        {s.granularitySec === 60 ? " full minutes" : ` blocks of ${s.granularitySec} seconds`}. The rest goes back to your wallet.
      </p>
      </section>

      {s.state === "expired" && <Empty title="This link is no longer active"><p>Ask whoever is charging you for a new one.</p></Empty>}
      {final && s.state !== "expired" && !address && <p><a className="boton" href={`/r/${id}`}>View the receipt</a></p>}

      {!final && !address && s.state === "created" && (
        <div className="pila">
          {known ? (
            <>
              <button type="button" className="boton" disabled={!!action.busy} onClick={() => open("known")}>Continue with my passkey</button>
              <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => open("create")}>Create a new wallet</button>
            </>
          ) : (
            <>
              <button type="button" className="boton" disabled={!!action.busy} onClick={() => open("create")}>Pay with fingerprint or face</button>
              <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => open("connect")}>I have an account</button>
            </>
          )}
          {extensionButton("Pay with Varial")}
        </div>
      )}
      {!final && !address && s.state !== "created" && (
        <div className="aviso">
          <p>This session is already open, and this tab does not have it loaded. If you are the payer, open your
            wallet again to see it, continue, or recover your deposit.</p>
          <button type="button" className="boton" disabled={!!action.busy} onClick={() => open(known ? "known" : "connect")}>Continue with my passkey</button>
          {extensionButton("Continue with Varial")}
        </div>
      )}
      {!final && !address && <p className="nota">{NOTE}</p>}

      {address && (
        <WalletPanel address={address} funds={funds} give={Number((need + 9_999_999n) / 10_000_000n)}
          prepare={address.startsWith("G") ? async () => {
            const { prepareAccount } = await import("../../../web/testnet.ts");
            await prepareAccount(address, (xdr) => signWithFreighter(address, xdr));
          } : undefined}>
          {s.state === "created" && !metering.current && balance !== null && balance < need && (
            <p className="aviso">Your wallet has <Amount units={balance} /> and <Amount units={need} /> are needed. Use "Get test USDC".</p>
          )}
          <p className="nota">{NOTE}</p>
        </WalletPanel>
      )}
      {address && tools && metering.current && (
        <>
          <Meter s={s} tools={tools} address={address} onEnd={() => { void reload(); void funds.refresh(); }} />
          {final && (
            <>
              <p className="nota">{billed(s.intervals, s.runningMs)}. {FULL_ONLY}</p>
              <p><a className="boton" href={`/r/${id}`}>View the receipt</a></p>
            </>
          )}
        </>
      )}
      <p role="status">{action.busy}</p>
      {action.error && <p className="aviso" role="alert">{action.error}</p>}
      {error && <Failed error={error} retry={reload} />}
    </div>
  );
}

function Receipt() {
  const { data: s, error, reload } = useLoad(() => api<SessionView>(`/api/public/sessions/${id}`), 5000);
  if (!s) {
    if (error && (error as { status?: number }).status === 404) return <Missing />;
    return error ? <Failed error={error} retry={reload} /> : <Loading />;
  }
  if (!isFinal(s.state) || s.returned === null) {
    return (
      <Empty title="No receipt yet">
        <p>{s.state === "expired" ? "This link was disabled without being used." : "The receipt appears when the session ends."}</p>
      </Empty>
    );
  }
  return (
    <div className="angosto">
      <article className="boleta">
        <p className="boleta-marca"><img src="/maria-isotype.svg" alt="" width="32" height="18" />maria protocol</p>
        <p className="boleta-tipo">Receipt</p>
        <h1>{s.name}</h1>
        <dl className="recibo puntada">
          <div><dt>Date</dt><dd>{date(s.endedAt ?? s.createdAt)}</dd></div>
          <div><dt>Time</dt><dd>{billed(s.intervals, s.runningMs)}</dd></div>
          <div><dt>Hourly rate</dt><dd>{usdc(s.ratePerHour)}</dd></div>
          <div><dt>Charged</dt><dd>{usdc(s.total)}</dd></div>
          <div><dt>Fee ({percent(s.feeBps)})</dt><dd>{usdc(s.fee)}</dd></div>
          <div><dt>Payee received</dt><dd>{usdc(s.net)}</dd></div>
          <div><dt>Returned to payer</dt><dd>{usdc(s.returned)}</dd></div>
          <div><dt>Payee wallet</dt><dd title={s.payee}>{short(s.payee)}</dd></div>
        </dl>
        <p className="nota">{FULL_ONLY}</p>
        <div className="corte" aria-hidden="true" />
        <p className="boleta-total"><span>Total</span><b><Amount units={BigInt(s.total)} unit="" /> <small>USDC</small></b></p>
        {s.tx && (
          <p className="boleta-tx">
            <a href={txUrl(s.tx)} target="_blank" rel="noopener noreferrer" title={s.tx}>
              tx {s.tx.slice(0, 10)}…{s.tx.slice(-10)} ↗
            </a>
            <span>View the transaction on the test network</span>
          </p>
        )}
        <p className="boleta-pie">maria protocol · Stellar</p>
      </article>
      <div className="pila">
        <CopyButton text={location.href} label="Copy receipt link" />
        {"share" in navigator && (
          <button type="button" className="boton" onClick={() => void navigator.share({ title: `Receipt: ${s.name}`, url: location.href }).catch(() => {})}>Share</button>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById("app")!).render(
  !/^[A-Za-z0-9_-]{22}$/.test(id) ? <Missing /> : path.startsWith("/r/") ? <Receipt /> : <Pay />);
