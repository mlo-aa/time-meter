import { Page } from "../layout.tsx";
import { DOCS, type Doc } from "./pages.tsx";

export const href = (slug: string) => (slug ? `/docs/${slug}/` : "/docs/");

export function DocPage({ doc }: { doc: Doc }) {
  return (
    <Page title={`${doc.title} · Docs de Time Meter`} description={doc.summary} script="/docs.js">
      <div className="ancho docs">
        <nav className="lateral" aria-label="Documentación">
          <label htmlFor="buscar">Buscar en las docs</label>
          <input id="buscar" type="search" autoComplete="off" placeholder="p. ej. reembolso" />
          <ul id="resultados" aria-live="polite" />
          <p id="sin-resultados" role="status" hidden>No encontramos nada con esas palabras.</p>
          <details className="menu">
          <summary>Secciones: {doc.slug ? doc.title : "Inicio"}</summary>
          <ul>
            {DOCS.map((d) => (
              <li key={d.slug}>
                <a href={href(d.slug)} aria-current={d === doc ? "page" : undefined}>{d.slug ? d.title : "Inicio"}</a>
              </li>
            ))}
          </ul>
          </details>
        </nav>
        <article><h1>{doc.title}</h1>{doc.body}</article>
      </div>
      {doc.script && <script type="module" src={doc.script} />}
    </Page>
  );
}
