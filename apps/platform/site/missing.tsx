import { Page } from "./layout.tsx";
import { Choque } from "./taxi.tsx";

/** El servidor la entrega, con estado 404, para cualquier ruta que no existe. */
export const Missing = () => (
  <Page path="/404" title="Page not found · Maria Protocol" description="This route does not exist on the meter.">
    <div className="perdido ancho">
      <Choque />
      <h1>404 · Wrong turn.</h1>
      <p>This route does not exist on the meter.</p>
      <a className="pildora" href="/">Back to home</a>
    </div>
  </Page>
);
