// Capturas de cada página en celular y computadora, con un navegador Chromium sin ventana
// y un perfil temporal. Necesita el sitio corriendo (npm run site).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { DOCS } from "./site/docs/pages.tsx";

const BROWSER = process.env.BROWSER_PATH ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const BASE = "http://localhost:4173";
// Las pantallas de /app, /s y /r se capturan en e2e-browser.ts, con sesión real.
const PAGES = ["/", "/dashboard/", ...DOCS.map((d) => (d.slug ? `/docs/${d.slug}/` : "/docs/"))];
const SIZES = { celular: { width: 390, height: 844, mobile: true }, compu: { width: 1280, height: 800, mobile: false } };

const profile = mkdtempSync(join(tmpdir(), "tm-capturas-"));
const browser = spawn(BROWSER, [
  "--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`,
  "--no-first-run", "--disable-background-networking", "--disable-sync", "about:blank",
], { stdio: "ignore" });

try {
  let target: { webSocketDebuggerUrl: string } | undefined;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200);
    target = await fetch("http://127.0.0.1:9333/json/list")
      .then((r) => r.json()).then((list) => list.find((t: { type: string }) => t.type === "page")).catch(() => undefined);
  }
  const socket = new WebSocket(target!.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  let id = 0;
  const waiting = new Map<number, (message: any) => void>();
  const errors: string[] = [];
  let current = "";
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) waiting.get(message.id)?.(message);
    if (message.method === "Runtime.exceptionThrown") errors.push(`${current}: excepción`);
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      errors.push(`${current}: ${message.params.entry.text}`);
    }
  });
  const send = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
    waiting.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression: string) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  mkdirSync("docs/capturas", { recursive: true });

  for (const [device, size] of Object.entries(SIZES)) {
    await send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1 });
    for (const path of PAGES) {
      current = `${device} ${path}`;
      await send("Page.navigate", { url: BASE + path });
      await sleep(700);
      const width = await evaluate("document.documentElement.scrollWidth");
      if (width > size.width) errors.push(`${current}: se desborda (${width}px)`);
      const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 70, captureBeyondViewport: true });
      const name = path.replace(/^\/|\/$/g, "").replaceAll("/", "-") || "inicio-sitio";
      writeFileSync(`docs/capturas/${device}-${name}.jpg`, Buffer.from(shot.data, "base64"));
    }
  }

  // Comportamiento: buscador, vista previa y taxímetro.
  current = "buscador";
  await send("Page.navigate", { url: `${BASE}/docs/` });
  await sleep(700);
  const search = (q: string) => evaluate(`(async()=>{const i=document.getElementById("buscar");i.value=${JSON.stringify(q)};
    i.dispatchEvent(new Event("input"));await new Promise(r=>setTimeout(r,400));
    return [[...document.querySelectorAll("#resultados a")].map(a=>a.textContent).join(", "),!document.getElementById("sin-resultados").hidden]})()`);
  console.log("buscar 'reembolso':", await search("reembolso"));
  console.log("buscar 'zzzz':", await search("zzzz"));
  current = "vista previa";
  await send("Page.navigate", { url: `${BASE}/docs/react/` });
  await sleep(900);
  console.log("vista previa:", await evaluate(`(async()=>{const out=[];for(const b of document.querySelectorAll(".selector button")){
    b.click();await new Promise(r=>setTimeout(r,100));out.push(b.textContent+" → "+document.querySelector(".tm-state").textContent)}return out.join(" | ")})()`));
  current = "taxímetro";
  await send("Emulation.setEmulatedMedia", { features: [] });
  await send("Page.navigate", { url: `${BASE}/` });
  await sleep(500);
  const read = () => evaluate(`document.getElementById("monto").textContent`);
  const before = await read();
  await sleep(1500);
  const after = await read();
  await evaluate(`document.getElementById("pausa").click()`);
  const paused = await read();
  await sleep(1000);
  console.log("taxímetro:", before, "→", after, "| en pausa queda", paused, await read());

  console.log(`capturas: ${PAGES.length * 2} | problemas: ${errors.length}`);
  for (const error of errors) console.log(" -", error);
  socket.close();
} finally {
  browser.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
