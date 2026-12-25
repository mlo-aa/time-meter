import { useEffect, useState } from "react";
import { api, mount } from "../comun/pagina.tsx";

function Mostrador({ sessionUrl }: { sessionUrl: string }) {
  const id = sessionUrl.split("/").pop()!;
  const [encendido, setEncendido] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setInterval(() => {
      api<{ encendido: boolean }>(`/api/proyector?id=${id}`)
        .then((p) => setEncendido(p.encendido), () => setEncendido(false));
    }, 1000);
    return () => clearInterval(timer);
  }, [id]);

  const order = (action: string) => () => {
    setError("");
    api(`/api/mostrador/${action}?id=${id}`, "POST").catch((e) => setError(e.message));
  };

  return (
    <aside>
      <p><strong>Projector: {encendido ? "on" : "off"}</strong></p>
      <p>Front desk (payee side):</p>
      <button onClick={order("cortar")}>Cut off</button>
      <button onClick={order("reactivar")}>Resume</button>
      <button onClick={order("recibir")}>Take equipment back</button>
      <p role="alert">{error}</p>
    </aside>
  );
}

mount({
  title: "Projector rental",
  action: "Rent (10 minutes max)",
  maxRatePerHour: "12.00",
  children: (url) => <Mostrador sessionUrl={url} />,
});
