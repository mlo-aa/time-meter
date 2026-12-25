// Genera el sitio estático en apps/platform/dist.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocPage, href } from "./site/docs/layout.tsx";
import { DOCS } from "./site/docs/pages.tsx";
import { Landing } from "./site/landing.tsx";
import { Page } from "./site/layout.tsx";

const root = fileURLToPath(new URL(".", import.meta.url));
const out = `${root}dist`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

function page(path: string, element: ReactElement) {
  mkdirSync(`${out}${path}`, { recursive: true });
  writeFileSync(`${out}${path}index.html`, `<!doctype html>${renderToStaticMarkup(element)}`);
}

page("/", <Landing />);
// Las pantallas con datos: un marco estático y React adentro.
const shell = (title: string, script: string) => (
  <Page title={title} description={title} script={script}>
    <div id="app" className="ancho"><noscript>This screen needs JavaScript.</noscript></div>
  </Page>
);
page("/app/", shell("Charge with Maria", "/app.js"));
page("/s/", shell("Pay with Maria", "/pay.js"));
page("/r/", shell("Maria receipt", "/pay.js"));
page("/dashboard/", shell("Maria dashboard for integrators", "/dashboard.js"));
for (const doc of DOCS) page(href(doc.slug), <DocPage doc={doc} />);

const decode: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&amp;": "&" };
const textOf = (element: ReactElement) => renderToStaticMarkup(element)
  .replace(/<[^>]+>/g, " ")
  .replace(/&(lt|gt|quot|#x27|amp);/g, (e) => decode[e])
  .replace(/\s+/g, " ");
writeFileSync(`${out}/search.json`, JSON.stringify(DOCS.map((d) => ({
  title: d.title, url: href(d.slug), text: `${d.summary} ${textOf(<>{d.body}</>)}`,
}))));

cpSync(`${root}brand/site.css`, `${out}/site.css`);
for (const file of ["maria-isotype-16.svg", "maria-isotype-32.svg", "maria-isotype.svg", "v5-hero-dome-red.png", "og.png"]) {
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
