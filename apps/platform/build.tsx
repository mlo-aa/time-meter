// Genera el sitio estático en apps/platform/dist.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocPage, href } from "./site/docs/layout.tsx";
import { DOCS } from "./site/docs/pages.tsx";
import { Landing, Soon } from "./site/landing.tsx";

const root = fileURLToPath(new URL(".", import.meta.url));
const out = `${root}dist`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

function page(path: string, element: ReactElement) {
  mkdirSync(`${out}${path}`, { recursive: true });
  writeFileSync(`${out}${path}index.html`, `<!doctype html>${renderToStaticMarkup(element)}`);
}

page("/", <Landing />);
page("/app/", <Soon title="Cobrar con Time Meter" text="Acá vas a crear sesiones, compartir el link y ver lo cobrado, sin programar." />);
page("/dashboard/", <Soon title="Panel para integradores" text="Proyectos, llaves de API, sesiones, ingresos y webhooks." />);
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
cpSync(`${root}brand/logo.svg`, `${out}/logo.svg`);
await build({
  entryPoints: [`${root}client/landing.ts`, `${root}client/docs.ts`, `${root}client/preview.tsx`],
  outdir: out, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
  jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});
console.log("Sitio en apps/platform/dist");
