// Mentoría: se cobra por minuto. El servidor solo crea sesiones y escucha qué pasa.
import { serve } from "../comun/servidor.ts";

await serve({
  port: 3001,
  dir: new URL("./", import.meta.url),
  // Aquí abrirías o cerrarías la videollamada.
  onStateChange: (s) => console.log(`llamada ${s.sessionId}: ${s.state === "running" ? "abierta" : "cerrada"}`),
  routes: (meter, payee) => ({
    "GET /api/config": async () => ({ payee }),
    "POST /api/sesion": () => meter.createSession({
      payee, ratePerHour: "20.00", granularitySec: 60, maxDurationSec: 30 * 60,
    }),
  }),
});
