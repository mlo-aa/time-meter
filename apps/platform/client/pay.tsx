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
  <Empty title="Este link no existe"><p>Pedile uno nuevo a quien te va a cobrar.</p></Empty>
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
    void action.run("Retomando…", async () => {
      const t = await load();
      if (!t.wallet.saved("pagar")) return;
      await ready(t, (await t.wallet.connectWallet("pagar")).contractId);
    });
  }, [started]);

  if (!s) {
    if (error && (error as { status?: number }).status === 404) return <Missing />;
    return error ? <Failed error={error} retry={reload} /> : <Loading />;
  }
  const open = (create: boolean) => action.run(create ? "Creando tu cuenta… (hasta 30 segundos)" : "Abriendo tu cuenta…", async () => {
    const t = await load();
    const wallet = create ? await t.wallet.createWallet("pagar", `Pagos ${new Date().toLocaleDateString("es-CR")}`) : await t.wallet.connectWallet("pagar");
    await ready(t, wallet.contractId);
  });
  const need = BigInt(s.deposit);
  const final = isFinal(s.state);

  return (
    <div className="angosto">
      <p className="nota">Te cobra</p>
      <h1>{s.name}</h1>
      <p className="nota">Wallet que recibe: <span title={s.payee}>{short(s.payee)}</span></p>
      <dl className="recibo">
        <div><dt>Tarifa por hora</dt><dd>{usdc(s.ratePerHour)}</dd></div>
        <div><dt>Máximo que apartás</dt><dd>{usdc(s.deposit)}</dd></div>
        <div><dt>Duración máxima</dt><dd>{Math.round(s.maxDurationSec / 60)} min</dd></div>
        <div><dt>Comisión</dt><dd>{percent(s.feeBps)}</dd></div>
      </dl>
      <p className="nota">
        La comisión sale de lo que recibe quien cobra: vos pagás solo el tiempo usado, por
        {s.granularitySec === 60 ? " minutos completos" : ` bloques de ${s.granularitySec} segundos`}. El resto vuelve a tu wallet.
      </p>

      {s.state === "expired" && <Empty title="Este link ya no está activo"><p>Pedile uno nuevo a quien te va a cobrar.</p></Empty>}
      {final && s.state !== "expired" && !address && <p><a className="boton" href={`/r/${id}`}>Ver el recibo</a></p>}

      {!final && !address && s.state === "created" && (
        <div className="pila">
          <button type="button" className="boton" disabled={!!action.busy} onClick={() => open(true)}>Pagar con huella o rostro</button>
          <button type="button" className="boton claro" disabled={!!action.busy} onClick={() => open(false)}>Ya tengo cuenta</button>
        </div>
      )}
      {!final && !address && s.state !== "created" && !started && (
        <p className="aviso">Esta sesión ya la abrió otra persona o se abrió en otra pestaña.</p>
      )}

      {address && tools && balance !== null && s.state === "created" && balance < need && (
        <div className="aviso">
          <p>Tu wallet tiene {money(balance)} USDC y hacen falta {money(need)}.</p>
          <button type="button" className="boton" disabled={!!action.busy} onClick={() => action.run("Consiguiendo dinero de prueba… (unos 30 segundos)", async () => {
            const whole = Number((need + 9_999_999n) / 10_000_000n);
            await tools.testnet.fundWallet(address, whole);
            await ready(tools, address);
          })}>Conseguir dinero de prueba</button>
        </div>
      )}
      {address && tools && balance !== null && (s.state !== "created" || balance >= need) && (
        <>
          <p className="nota">Tu wallet: {money(balance)} USDC al entrar.</p>
          <Meter s={s} tools={tools} address={address} onEnd={() => void reload()} />
          {final && <p><a className="boton" href={`/r/${id}`}>Ver el recibo</a></p>}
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
      <Empty title="Todavía no hay recibo">
        <p>{s.state === "expired" ? "Este link se desactivó sin usarse." : "El recibo aparece cuando la sesión termine."}</p>
      </Empty>
    );
  }
  return (
    <div className="angosto tarjeta">
      <span className="bandera">Recibo</span>
      <h1>{s.name}</h1>
      <div className="cifra">{money(BigInt(s.total))}</div>
      <strong>USDC · {clock(s.runningMs)}</strong>
      <dl className="recibo">
        <div><dt>Fecha</dt><dd>{date(s.endedAt ?? s.createdAt)}</dd></div>
        <div><dt>Tarifa por hora</dt><dd>{usdc(s.ratePerHour)}</dd></div>
        <div><dt>Cobrado</dt><dd>{usdc(s.total)}</dd></div>
        <div><dt>Comisión ({percent(s.feeBps)})</dt><dd>{usdc(s.fee)}</dd></div>
        <div><dt>Recibió quien cobra</dt><dd>{usdc(s.net)}</dd></div>
        <div><dt>Devuelto a quien pagó</dt><dd>{usdc(s.returned)}</dd></div>
        <div><dt>Wallet que cobró</dt><dd title={s.payee}>{short(s.payee)}</dd></div>
      </dl>
      {s.tx && <p><a href={txUrl(s.tx)} target="_blank" rel="noopener noreferrer">Ver la transacción en la red de prueba</a></p>}
      <div className="pila">
        <CopyButton text={location.href} label="Copiar link del recibo" />
        {"share" in navigator && (
          <button type="button" className="boton" onClick={() => void navigator.share({ title: `Recibo: ${s.name}`, url: location.href }).catch(() => {})}>Compartir</button>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById("app")!).render(
  !/^[A-Za-z0-9_-]{22}$/.test(id) ? <Missing /> : path.startsWith("/r/") ? <Receipt /> : <Pay />);
