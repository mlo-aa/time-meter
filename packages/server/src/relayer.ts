// El relayer público de SDF no admite llamadas desde un navegador (CORS): el servidor las reenvía.

const RELAYER = "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev";

export interface RelayerProxyOptions {
  /** Relayer al que se reenvía. Por defecto, el público de SDF en Testnet. */
  url?: string;
  /** Tamaño máximo del cuerpo. */
  maxBytes?: number;
  /** Reemplazable en pruebas. */
  fetch?: typeof fetch;
}

/**
 * Handler `Request → Response` para montar en `/relayer` (con `toNodeHandler` en Node).
 * No trae autenticación ni límite de uso: ponelos delante.
 */
export function createRelayerProxy(options: RelayerProxyOptions = {}) {
  const { url = RELAYER, maxBytes = 32_000, fetch: send = fetch } = options;
  const json = { "content-type": "application/json" };
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    const body = await request.arrayBuffer();
    if (body.byteLength > maxBytes) return new Response(null, { status: 413 });
    try {
      const reply = await send(url, { method: "POST", headers: json, body, signal: AbortSignal.timeout(60_000) });
      return new Response(await reply.arrayBuffer(), { status: reply.status, headers: json });
    } catch {
      return Response.json({ success: false, error: "The relayer did not respond" }, { status: 502 });
    }
  };
}
