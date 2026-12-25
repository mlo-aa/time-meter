import type { ReactNode } from "react";

export const REPO = "https://github.com/mlo-aa/time-meter";
export const DEMO = "https://adventurous-truth-production-10a4702e.up.railway.app";
export const PROOF = "https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38";
// Las etiquetas sociales necesitan direcciones completas.
const SITE = process.env.PUBLIC_URL ?? "https://time-meter-production.up.railway.app";

export const Brand = () => (
  <a className="marca" href="/"><img src="/maria-isotype-32.svg" alt="" width="32" height="32" />maria</a>
);

export function Page(p: { title: string; description: string; script?: string; landing?: boolean; children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{p.title}</title>
        <meta name="description" content={p.description} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Maria Protocol" />
        <meta property="og:title" content={p.title} />
        <meta property="og:description" content={p.description} />
        <meta property="og:image" content={`${SITE}/og.png`} />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="icon" href="/maria-isotype-16.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/site.css" />
      </head>
      <body>
        <a className="salto" href="#contenido">Skip to content</a>
        {!p.landing && <div className="testnet">Test version: it uses Stellar Testnet test money. Not real money.</div>}
        <header className="sitio">
          <div className="ancho">
            <Brand />
            <nav aria-label="Main">
              {p.landing ? (
                <>
                  <a href="#how">How it works</a>
                  <a href="#developers">Developers</a>
                  <a href="#use-cases">Use cases</a>
                </>
              ) : (
                <>
                  <a href="/app/">Charge</a>
                  <a href="/dashboard/">Dashboard</a>
                  <a href="/docs/">Docs</a>
                </>
              )}
              <a href={REPO}>GitHub</a>
            </nav>
            <a className="pildora" href={DEMO}>Try <span className="largo">live </span>meter →</a>
          </div>
        </header>
        <main id="contenido">{p.children}</main>
        <footer>
          <div className="ancho">
            <Brand />
            <p>Live on Stellar Testnet with MPP payment channels &amp; passkeys. Test money only: the payment contract is not audited.</p>
            <nav aria-label="Footer">
              <a className="rojo" href={PROOF}>Stellar Expert Testnet ↗</a>
              <a href={REPO}>github.com/mlo-aa/time-meter ↗</a>
              <a href="/app/">Open the app</a>
              <a href={`${REPO}/blob/main/LICENSE`}>MIT License</a>
            </nav>
          </div>
        </footer>
        {p.script && <script type="module" src={p.script} />}
      </body>
    </html>
  );
}
