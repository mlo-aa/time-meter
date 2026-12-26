import { Page } from "../layout.tsx";
import { DOCS, GROUPS, type Doc } from "./pages.tsx";

export const href = (slug: string) => (slug ? `/docs/${slug}/` : "/docs/");

export function DocPage({ doc }: { doc: Doc }) {
  return (
    <Page path={href(doc.slug)} title={`${doc.title} · Maria docs`} description={doc.summary} script="/docs.js">
      <div className="ancho docs">
        <nav className="lateral" aria-label="Documentation">
          <label htmlFor="buscar">Search the docs</label>
          <input id="buscar" type="search" autoComplete="off" placeholder="e.g. refund" />
          <ul id="resultados" aria-live="polite" />
          <p id="sin-resultados" role="status" hidden>Nothing matches those words.</p>
          <details className="menu">
          <summary>Sections: {doc.slug ? doc.title : "Overview"}</summary>
          {GROUPS.map((group) => (
            <div className="grupo" key={group}>
              <p>{group}</p>
              <ul>
                {DOCS.filter((d) => d.group === group).map((d) => (
                  <li key={d.slug}>
                    <a href={href(d.slug)} aria-current={d === doc ? "page" : undefined}>{d.slug ? d.title : "Overview"}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          </details>
        </nav>
        <article><h1>{doc.title}</h1>{doc.body}</article>
      </div>
      {doc.script && <script type="module" src={doc.script} />}
    </Page>
  );
}
