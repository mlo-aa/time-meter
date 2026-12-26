// Las herramientas MCP sobre /api/v1 y el protocolo (JSON-RPC 2.0, un mensaje por línea).
// Sin SDK: son cinco herramientas y no hace falta otra dependencia.
import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{22}$/).describe("Session id (22 characters)");
const one = z.strictObject({ session_id: id });

interface Tool {
  description: string;
  input: z.ZodType;
  call(args: any): [method: "GET" | "POST", path: string, body?: object];
}

export const TOOLS: Record<string, Tool> = {
  create_session: {
    description: "Create a metered session and get the URL the payer opens. Amounts are Stellar Testnet USDC.",
    input: z.strictObject({
      name: z.string().min(1).max(60).describe("What is being charged"),
      rate: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/).describe('USDC per hour, e.g. "20.00"'),
      minutes: z.number().int().min(1).max(480).describe("Maximum duration; the payer sets aside rate × duration"),
      granularity_sec: z.union([z.literal(10), z.literal(60)]).default(60).describe("Charging interval in seconds"),
    }),
    call: ({ name, rate, minutes, granularity_sec }) =>
      ["POST", "/sessions", { name, rate, minutes, granularitySec: granularity_sec }],
  },
  get_session: {
    description: "Read one session: state, running time, total, fee, returned deposit and transaction.",
    input: one,
    call: ({ session_id }) => ["GET", `/sessions/${session_id}`],
  },
  list_sessions: {
    description: "List the last 100 sessions of this project.",
    input: z.strictObject({}),
    call: () => ["GET", "/sessions"],
  },
  pause_session: {
    description: "Pause a running session from the payee side.",
    input: one,
    call: ({ session_id }) => ["POST", `/sessions/${session_id}/pause`, {}],
  },
  stop_and_settle: {
    description: "Stop the meter, charge what the payer authorized and return the rest. An unopened session is disabled.",
    input: one,
    call: ({ session_id }) => ["POST", `/sessions/${session_id}/close`, {}],
  },
};

export interface Options {
  url: string;
  key: string | undefined;
  fetch?: typeof fetch;
}

export async function callTool(name: string, args: unknown, options: Options): Promise<{ text: string; isError: boolean }> {
  const fail = (text: string) => ({ text, isError: true });
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!tool) return fail(`Unknown tool: ${name}`);
  const parsed = tool.input.safeParse(args ?? {});
  if (!parsed.success) return fail(z.prettifyError(parsed.error));
  if (!options.key) return fail("MARIA_API_KEY is not set. Create a key at /dashboard/.");
  const [method, path, body] = tool.call(parsed.data);
  try {
    const response = await (options.fetch ?? fetch)(`${options.url.replace(/\/+$/, "")}/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${options.key}` },
      body: body && JSON.stringify(body),
      // Cerrar espera a la red; nunca seguir una redirección con la llave puesta.
      signal: AbortSignal.timeout(90_000),
      redirect: "error",
    });
    const text = await response.text();
    return { text: response.ok ? text : `HTTP ${response.status}: ${text}`, isError: !response.ok };
  } catch (error) {
    return fail(`Request failed: ${(error as Error).message}. Creating is not idempotent: list sessions before retrying.`);
  }
}

/** Un mensaje entra, a lo sumo uno sale (las notificaciones no se contestan). */
export async function handle(message: any, options: Options): Promise<object | null> {
  const { id, method, params } = message ?? {};
  if (id === undefined || id === null) return null;
  const reply = (result: object) => ({ jsonrpc: "2.0", id, result });
  if (method === "initialize") {
    return reply({
      protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "maria-protocol", version: "0.1.0" },
    });
  }
  if (method === "ping") return reply({});
  if (method === "tools/list") {
    return reply({
      tools: Object.entries(TOOLS).map(([name, tool]) => ({
        name, description: tool.description, inputSchema: z.toJSONSchema(tool.input, { io: "input" }),
      })),
    });
  }
  if (method === "tools/call") {
    const { text, isError } = await callTool(String(params?.name), params?.arguments, options);
    return reply({ content: [{ type: "text", text }], isError });
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
}
