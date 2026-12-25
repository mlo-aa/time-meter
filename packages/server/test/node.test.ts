// El adaptador para Node: un pedido raro no puede tumbar el proceso.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { test } from "node:test";
import { toNodeHandler } from "../src/index.ts";

test("TRACE y un cuerpo cortado no tumban el servidor", async () => {
  const server = createServer(toNodeHandler(async () => new Response("ok")));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const raw = (text: string) => new Promise<string>((resolve) => {
    let got = "";
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(text);
      setTimeout(() => socket.destroy(), 200);
    });
    socket.on("data", (d) => (got += d));
    socket.on("error", () => {});
    socket.on("close", () => resolve(got));
  });
  assert.match(await raw("TRACE /x HTTP/1.1\r\nhost: a\r\n\r\n"), /^HTTP\/1\.1 400/);
  await raw('POST /x HTTP/1.1\r\nhost: a\r\ncontent-length: 99\r\n\r\n{"a"');
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), "ok");
  server.close();
});
