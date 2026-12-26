// Con la sesión abierta, la píldora de arriba deja de ofrecer registrarse.
export function markSignedIn() {
  const cta = document.querySelector(".accion .cta");
  if (cta) cta.textContent = "Open app";
}

/** Para las páginas estáticas, que no saben si hay sesión. */
export async function checkSignedIn() {
  const me = await fetch("/api/session").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (me) markSignedIn();
}
