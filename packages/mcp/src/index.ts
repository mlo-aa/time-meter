#!/usr/bin/env node
// Stdio entry point. Only the protocol goes to stdout.
import { createInterface } from "node:readline";
import { handle } from "./server.ts";

const options = {
  url: process.env.MARIA_API_URL ?? "https://maria-protocol.up.railway.app",
  key: process.env.MARIA_API_KEY,
};
const send = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);

createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const answer = await handle(message, options);
  if (answer) send(answer);
});
