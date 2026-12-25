import assert from "node:assert/strict";
import { test } from "node:test";
import { createRelayerProxy } from "../src/index.ts";

const post = (body: string) => new Request("http://app.test/relayer", { method: "POST", body });

test("el proxy del relayer reenvía solo POST pequeños y no se cae si el relayer falla", async () => {
  const sent: string[] = [];
  const proxy = createRelayerProxy({
    url: "https://relayer.test",
    fetch: (async (url: string, init: RequestInit) => {
      sent.push(`${url} ${new TextDecoder().decode(init.body as ArrayBuffer)}`);
      return Response.json({ success: true }, { status: 201 });
    }) as typeof fetch,
  });
  const ok = await proxy(post('{"xdr":"a"}'));
  assert.equal(ok.status, 201);
  assert.deepEqual(await ok.json(), { success: true });
  assert.deepEqual(sent, ['https://relayer.test {"xdr":"a"}']);
  assert.equal((await proxy(new Request("http://app.test/relayer"))).status, 405);
  assert.equal((await proxy(post("x".repeat(32_001)))).status, 413);
  assert.equal(sent.length, 1);
  const down = createRelayerProxy({ fetch: (async () => { throw new Error("sin red"); }) as typeof fetch });
  assert.equal((await down(post("{}"))).status, 502);
});
