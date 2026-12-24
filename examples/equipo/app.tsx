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
      <p><strong>Proyector: {encendido ? "encendido" : "apagado"}</strong></p>
      <p>Mostrador (lado del cobrador):</p>
      <button onClick={order("cortar")}>Cortar</button>
      <button onClick={order("reactivar")}>Reactivar</button>
      <button onClick={order("recibir")}>Recibir equipo</button>
      <p role="alert">{error}</p>
    </aside>
  );
}

mount({
  title: "Alquiler de proyector",
  action: "Alquilar (máximo 10 minutos)",
  maxRatePerHour: "12.00",
  children: (url) => <Mostrador sessionUrl={url} />,
});
