// The public SDF relayer rejects calls from a browser (CORS): the server forwards them.

const RELAYER = "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev";

export interface RelayerProxyOptions {
  /** Relayer to forward to. Defaults to the public SDF one on Testnet. */
  url?: string;
  /** Maximum body size. */
  maxBytes?: number;
  /** Replaceable in tests. */
  fetch?: typeof fetch;
}

/**
 * `Request → Response` handler to mount at `/relayer` (with `toNodeHandler` on Node).
 * No authentication or rate limiting included: put them in front.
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
