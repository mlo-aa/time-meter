import assert from "node:assert/strict";
import { test } from "node:test";
import { callTool, handle, TOOLS } from "../src/server.ts";

const KEY = "tm_test_example";
const ID = "A".repeat(22);
const fake = (status = 200, body = '{"ok":true}') => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(body, { status });
  }) as typeof globalThis.fetch;
  return { calls, options: { url: "https://maria.example/", key: KEY, fetch } };
};

test("cada herramienta llama a su ruta de /api/v1 con la llave", async () => {
  const { calls, options } = fake();
  await callTool("create_session", { name: "Room", rate: "20.00", minutes: 5 }, options);
  await callTool("get_session", { session_id: ID }, options);
  await callTool("list_sessions", {}, options);
  await callTool("pause_session", { session_id: ID }, options);
  await callTool("stop_and_settle", { session_id: ID }, options);
  assert.deepEqual(calls.map((c) => `${c.init.method} ${c.url.replace("https://maria.example/api/v1", "")}`), [
    "POST /sessions", `GET /sessions/${ID}`, "GET /sessions", `POST /sessions/${ID}/pause`, `POST /sessions/${ID}/close`,
  ]);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { name: "Room", rate: "20.00", minutes: 5, granularitySec: 60 });
  for (const call of calls) assert.equal((call.init.headers as Record<string, string>).authorization, `Bearer ${KEY}`);
});

test("rechaza argumentos de más, mal formados o sin llave, sin llamar a la red", async () => {
  const { calls, options } = fake();
  for (const [name, args] of [
    ["create_session", { name: "Room", rate: "20.00", minutes: 5, payee: "G" }],
    ["create_session", { name: "Room", rate: "abc", minutes: 5 }],
    ["get_session", { session_id: "../../api/me" }],
    ["delete_everything", {}],
  ] as const) {
    assert.ok((await callTool(name, args, options)).isError, name);
  }
  assert.ok((await callTool("list_sessions", {}, { ...options, key: undefined })).isError);
  assert.equal(calls.length, 0);
});

test("un error de la API llega como error de la herramienta, sin la llave", async () => {
  const result = await callTool("get_session", { session_id: ID }, fake(404, '{"error":"no_existe"}').options);
  assert.ok(result.isError && result.text.includes("404") && !result.text.includes(KEY));
});

test("protocolo: initialize, lista con esquemas estrictos, notificaciones y método desconocido", async () => {
  const { options } = fake();
  const ask = (method: string, params?: object, id: number | undefined = 1) =>
    handle({ jsonrpc: "2.0", id, method, params }, options) as Promise<any>;
  assert.equal((await ask("initialize", { protocolVersion: "2025-06-18" })).result.serverInfo.name, "maria-protocol");
  const { tools } = (await ask("tools/list")).result;
  assert.deepEqual(tools.map((t: any) => t.name), Object.keys(TOOLS));
  for (const t of tools) assert.equal(t.inputSchema.additionalProperties, false, t.name);
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }, options), null);
  assert.equal((await ask("resources/list")).error.code, -32601);
});
