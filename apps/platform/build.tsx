// Genera el sitio estático en apps/platform/dist.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocPage, href } from "./site/docs/layout.tsx";
import { DOCS } from "./site/docs/pages.tsx";
import { Landing } from "./site/landing.tsx";
import { Page } from "./site/layout.tsx";
import { Missing } from "./site/missing.tsx";
import { llms, llmsFull } from "./site/llms.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const out = `${root}dist`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

function page(path: string, element: ReactElement) {
  mkdirSync(`${out}${path}`, { recursive: true });
  writeFileSync(`${out}${path}index.html`, `<!doctype html>${renderToStaticMarkup(element)}`);
}

page("/", <Landing />);
writeFileSync(`${out}/404.html`, `<!doctype html>${renderToStaticMarkup(<Missing />)}`);
// Las pantallas con datos: un marco estático y React adentro.
const shell = (path: string, title: string, description: string, script: string) => page(path, (
  <Page path={path} title={title} description={description} script={script}>
    <div id="app" className="ancho"><noscript>This screen needs JavaScript.</noscript></div>
  </Page>
));
shell("/app/", "Charge with Maria",
  "Create a metered session, share the link and get paid in USDC only for the time used. Stellar Testnet.", "/app.js");
shell("/s/", "Pay with Maria",
  "See the rate and the maximum before you accept, then pay only for the time that runs. Stellar Testnet.", "/pay.js");
shell("/r/", "Maria receipt", "Receipt of a metered session settled on Stellar Testnet.", "/pay.js");
shell("/dashboard/", "Maria dashboard for integrators",
  "Projects, API keys, sessions, income and signed webhooks for the Maria REST API. Stellar Testnet.", "/dashboard.js");
for (const doc of DOCS) page(href(doc.slug), <DocPage doc={doc} />);

const decode: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&amp;": "&" };
const textOf = (element: ReactElement) => renderToStaticMarkup(element)
  .replace(/<[^>]+>/g, " ")
  .replace(/&(lt|gt|quot|#x27|amp);/g, (e) => decode[e])
  .replace(/\s+/g, " ");
writeFileSync(`${out}/search.json`, JSON.stringify(DOCS.map((d) => ({
  title: d.title, url: href(d.slug), text: `${d.summary} ${textOf(<>{d.body}</>)}`,
}))));

writeFileSync(`${out}/llms.txt`, llms());
writeFileSync(`${out}/llms-full.txt`, llmsFull(readFileSync(`${root}../../examples/agent-meter/agent.ts`, "utf8")));

cpSync(`${root}brand/site.css`, `${out}/site.css`);
for (const file of ["maria-isotype-16.svg", "maria-isotype-32.svg", "maria-isotype.svg", "maria-isotype-negativo.svg", "v5-hero-dome-red.png", "og.png", "arte-entrada.png"]) {
  cpSync(`${root}brand/${file}`, `${out}/${file}`);
}
// Tipografías con licencia OFL, servidas desde nuestro dominio junto con su licencia.
mkdirSync(`${out}/fonts`);
for (const [family, weights] of [["inter", [400, 500, 600, 700]], ["ibm-plex-mono", [500, 600]]] as const) {
  const from = `${root}../../node_modules/@fontsource/${family}`;
  for (const weight of weights) {
    const file = `${family}-latin-${weight}-normal.woff2`;
    cpSync(`${from}/files/${file}`, `${out}/fonts/${file}`);
  }
  cpSync(`${from}/LICENSE`, `${out}/fonts/${family}-LICENSE.txt`);
}
await build({
  entryPoints: ["landing.ts", "docs.ts", "preview.tsx", "app.tsx", "pay.tsx", "dashboard.tsx"].map((f) => `${root}client/${f}`),
  // Lo pesado (wallet y Stellar) se descarga solo cuando hace falta.
  outdir: out, bundle: true, splitting: true, format: "esm", platform: "browser", target: "es2022", minify: true,
  jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});
console.log("Sitio en apps/platform/dist");
