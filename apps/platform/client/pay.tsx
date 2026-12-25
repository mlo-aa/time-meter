// /s/:id (quien paga) y /r/:id (recibo). Sin cuenta: el link es la llave.
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { isFinal, type Descriptor } from "@time-meter/protocol";
import type { SessionView } from "../server/sessions.ts";
import {
  CopyButton, Empty, Failed, Loading, api, clock, date, money, parseUnits, percent, short, txUrl, usdc,
  useAction, useLoad,
} from "./ui.tsx";

const path = location.pathname.replace(/\/+$/, "");
const id = path.split("/")[2] ?? "";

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
    wallet: sdk.smartAccountWallet(wallet.kit()), storage: sessionStorage, expectedPayee: s.payee,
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
  const [balance, setBalance] = useState<bigint | null>(null);

  async function ready(t: Tools, contractId: string) {
    setAddress(contractId);
    setBalance(parseUnits((await t.testnet.usdcOf(contractId)).toFixed(7)));
  }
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
      if (!t.wallet.saved("pagar")) return;
      await ready(t, (await t.wallet.connectWallet("pagar")).contractId);
    });
  }, [started]);

  if (!s) {
    if (error && (error as { status?: number }).status === 404) return <Missing />;
    return error ? <Failed error={error} retry={reload} /> : <Loading />;
  }
  const open = (create: boolean) => action.run(create ? "Creating your account… (up to 30 seconds)" : "Opening your account…", async () => {
    const t = await load();
    const wallet = create ? await t.wallet.createWallet("pagar", `Payments ${new Date().toLocaleDateString("en-US")}`) : await t.wallet.connectWallet("pagar");
    await ready(t, wallet.contractId);
  });
  const need = BigInt(s.deposit);
  const final = isFinal(s.state);

  return (
    <div className="angosto">
      <p className="nota">You are being charged by</p>
      <h1>{s.name}</h1>
      <p className="nota">Receiving wallet: <span title={s.payee}>{short(s.payee)}</span></p>
      <dl className="recibo">
        <div><dt>Hourly rate</dt><dd>{usdc(s.ratePerHour)}</dd></div>
        <div><dt>Most you set aside</dt><dd>{usdc(s.deposit)}</dd></div>
        <div><dt>Maximum duration</dt><dd>{Math.round(s.maxDurationSec / 60)} min</dd></div>
        <div><dt>Fee</dt><dd>{percent(s.feeBps)}</dd></div>
      </dl>
      <p className="nota">
        The fee comes out of what the payee receives: you pay only for the time used, in
        {s.granularitySec === 60 ? " full minutes" : ` blocks of ${s.granularitySec} seconds`}. The rest goes back to your wallet.
      </p>

      {s.state === "expired" && <Empty title="This link is no longer active"><p>Ask whoever is charging you for a new one.</p></Empty>}
      {final && s.state !== "expired" && !address && <p><a className="boton" href={`/r/${id}`}>View the receipt</a></p>}

      {!final && !address && s.state === "created" && (
        <div className="pila">
          <button type="button" className="boton" disabled={!!action.busy} onClick={() => open(true)}>Pay with fingerprint or face</button>
          <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => open(false)}>I have an account</button>
        </div>
      )}
      {!final && !address && s.state !== "created" && !started && (
        <p className="aviso">Someone else already opened this session, or it was opened in another tab.</p>
      )}

      {address && tools && balance !== null && s.state === "created" && balance < need && (
        <div className="aviso">
          <p>Your wallet has {money(balance)} USDC and {money(need)} are needed.</p>
          <button type="button" className="boton" disabled={!!action.busy} onClick={() => action.run("Getting test money… (about 30 seconds)", async () => {
            const whole = Number((need + 9_999_999n) / 10_000_000n);
            await tools.testnet.fundWallet(address, whole);
            await ready(tools, address);
          })}>Get test money</button>
        </div>
      )}
      {address && tools && balance !== null && (s.state !== "created" || balance >= need) && (
        <>
          <p className="nota">Your wallet: {money(balance)} USDC when you came in.</p>
          <Meter s={s} tools={tools} address={address} onEnd={() => void reload()} />
          {final && <p><a className="boton" href={`/r/${id}`}>View the receipt</a></p>}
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
    <div className="angosto tarjeta">
      <span className="bandera">Receipt</span>
      <h1>{s.name}</h1>
      <div className="cifra">{money(BigInt(s.total))}</div>
      <strong>USDC · {clock(s.runningMs)}</strong>
      <dl className="recibo">
        <div><dt>Date</dt><dd>{date(s.endedAt ?? s.createdAt)}</dd></div>
        <div><dt>Hourly rate</dt><dd>{usdc(s.ratePerHour)}</dd></div>
        <div><dt>Charged</dt><dd>{usdc(s.total)}</dd></div>
        <div><dt>Fee ({percent(s.feeBps)})</dt><dd>{usdc(s.fee)}</dd></div>
        <div><dt>Payee received</dt><dd>{usdc(s.net)}</dd></div>
        <div><dt>Returned to payer</dt><dd>{usdc(s.returned)}</dd></div>
        <div><dt>Payee wallet</dt><dd title={s.payee}>{short(s.payee)}</dd></div>
      </dl>
      {s.tx && <p><a href={txUrl(s.tx)} target="_blank" rel="noopener noreferrer">View the transaction on the test network</a></p>}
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
