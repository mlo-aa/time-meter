// Alquiler de un proyector: cobra cada 30 s y el equipo solo funciona mientras corre el
// reloj. El mostrador (lado del cobrador) puede cortar, devolver el servicio y recibirlo.
import { serve } from "../comun/servidor.ts";

const encendidos = new Set<string>();

await serve({
  port: 3002,
  dir: new URL("./", import.meta.url),
  // Aquí mandarías la señal al enchufe o a la cerradura.
  onStateChange: (s) => {
    if (s.state === "running") encendidos.add(s.sessionId);
    else encendidos.delete(s.sessionId);
    console.log(`proyector ${s.sessionId}: ${encendidos.has(s.sessionId) ? "encendido" : "apagado"}`);
  },
  routes: (meter, payee) => ({
    "GET /api/config": async () => ({ payee }),
    "POST /api/sesion": () => meter.createSession({
      payee, ratePerHour: "12.00", granularitySec: 30, maxDurationSec: 10 * 60,
    }),
    "GET /api/proyector": async (q) => ({ encendido: encendidos.has(q.get("id")!) }),
    // En un proyecto real estas rutas van detrás del inicio de sesión del personal.
    "POST /api/mostrador/cortar": (q) => meter.pause(q.get("id")!),
    "POST /api/mostrador/reactivar": (q) => meter.resume(q.get("id")!),
    "POST /api/mostrador/recibir": (q) => meter.close(q.get("id")!),
  }),
});
