import type { ReactNode } from "react";

export const REPO = "https://github.com/mlo-aa/time-meter";
export const DEMO = "https://adventurous-truth-production-10a4702e.up.railway.app";

export function Page(p: { title: string; description: string; children: ReactNode; script?: string }) {
  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>{p.title}</title>
        <meta name="description" content={p.description} />
        <meta name="theme-color" content="#f4efe3" />
        <link rel="icon" href="/logo.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/site.css" />
      </head>
      <body>
        <a className="salto" href="#contenido">Saltar al contenido</a>
        <div className="testnet">Versión de prueba: usa dinero de prueba de Stellar Testnet. No es dinero real.</div>
        <header className="sitio">
          <div className="ancho">
            <a className="marca" href="/"><img src="/logo.svg" alt="" width="30" height="30" />time meter</a>
            <nav aria-label="Principal">
              <a href="/app/">Cobrar</a>
              <a href="/docs/">Docs</a>
              <a href={REPO}>Código</a>
            </nav>
          </div>
        </header>
        <main id="contenido">{p.children}</main>
        <footer><div className="ancho">Time Meter · código abierto con licencia MIT · el contrato de pago no está auditado.</div></footer>
        {p.script && <script type="module" src={p.script} />}
      </body>
    </html>
  );
}
