import type { ReactNode } from "react";

export const REPO = "https://github.com/mlo-aa/time-meter";
export const PROOF = "https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38";
// Las etiquetas sociales necesitan direcciones completas.
const SITE = process.env.PUBLIC_URL ?? "https://maria-protocol.up.railway.app";

const OG_ALT = "Maria: pay per minute on Stellar, with a live session meter";

export const Brand = ({ name = "maria" }) => (
  <a className="marca" href="/"><img src="/maria-isotype-32.svg" alt="" width="32" height="32" />{name}</a>
);

const LANDING_NAV = [["#how", "How it works"], ["#developers", "Developers"], ["#use-cases", "Use cases"], ["#faq", "FAQ"]];
const APP_NAV = [["/app/", "Charge"], ["/dashboard/", "Developers"], ["/docs/", "Docs"], ["/#faq", "FAQ"]];
const FOOTER: [string, string[][]][] = [
  ["Product", [["/app/", "Open the app"], ["/#how", "How it works"], ["/#faq", "FAQ"]]],
  ["Developers", [["/docs/", "Documentation"], ["/docs/api/", "REST API"], ["/dashboard/", "Developer console"], ["/docs/agents/", "For AI agents"], ["/llms.txt", "llms.txt"], [REPO, "GitHub repo"]]],
  ["Platform", [["/dashboard/admin", "Admin"], [PROOF, "Stellar Expert (Testnet)"]]],
];

export function Page(p: { title: string; description: string; path: string; script?: string; landing?: boolean; cta?: ReactNode; children: ReactNode }) {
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
        <meta property="og:url" content={`${SITE}${p.path}`} />
        <meta property="og:image" content={`${SITE}/og.png`} />
        <meta property="og:image:width" content="3200" />
        <meta property="og:image:height" content="1800" />
        <meta property="og:image:alt" content={OG_ALT} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={p.title} />
        <meta name="twitter:description" content={p.description} />
        <meta name="twitter:image" content={`${SITE}/og.png`} />
        <meta name="twitter:image:alt" content={OG_ALT} />
        <link rel="icon" href="/maria-isotype-16.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/site.css" />
      </head>
      <body>
        <a className="salto" href="#contenido">Skip to content</a>
        {!p.landing && <div className="testnet">Test version: it uses Stellar Testnet test money. Not real money.</div>}
        <header className="sitio">
          <div className="ancho barra">
            <span className="globo logo"><Brand name="maria protocol" /></span>
            <nav className="globo enlaces" aria-label="Main">
              {(p.landing ? LANDING_NAV : APP_NAV).map(([href, label]) => (
                <a key={href} href={href} aria-current={href !== "/" && p.path.startsWith(href) ? "page" : undefined}>{label}</a>
              ))}
            </nav>
            <a className="globo accion" href="/app/"><span className="cta"><span><span className="largo">Sign up / </span>Log in</span></span></a>
          </div>
        </header>
        <main id="contenido">{p.children}</main>
        <footer>
          <div className="ancho pie">
            {p.cta}
            <div className="pie-cuerpo">
              <div className="pie-marca">
                <Brand name="maria protocol" />
                <p>Pay by the minute in USDC on Stellar. Testnet only: no real money.</p>
                <p className="firma">Built by <a href="https://nirostudio.vercel.app/" target="_blank" rel="noopener">Niro Studio</a></p>
              </div>
              <div className="pie-columnas">
                {FOOTER.map(([title, links]) => (
                  <nav key={title} aria-label={title}>
                    <h2>{title}</h2>
                    {links.map(([href, label]) => <a key={label} href={href}>{label}</a>)}
                  </nav>
                ))}
              </div>
            </div>
          </div>
        </footer>
        {p.script && <script type="module" src={p.script} />}
      </body>
    </html>
  );
}
