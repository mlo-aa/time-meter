// Vista previa de la portada: un segundo por segundo, cobrado por minuto completo.
const taxi = document.getElementById("taxi")!;
const time = document.getElementById("reloj")!;
const amount = document.getElementById("monto")!;
const dots = document.getElementById("puntos")!.children;
const badge = taxi.querySelector(".bandera")!;
const pause = document.getElementById("pausa")!;
const two = (n: number) => String(n).padStart(2, "0");
let seconds = Number(taxi.dataset.start);
let timer: ReturnType<typeof setInterval> | undefined;

function paint() {
  time.textContent = `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  amount.textContent = `$${Math.floor(seconds / 60)}.00`;
  const filled = Math.round((seconds / 3600) * dots.length);
  Array.from(dots).forEach((dot, i) => dot.toggleAttribute("data-on", i < filled));
}

function set(state: "running" | "paused" | "settled") {
  clearInterval(timer);
  if (state === "running") {
    timer = setInterval(() => {
      seconds = (seconds + 1) % 3601;
      paint();
    }, 1000);
  }
  badge.textContent = state;
  badge.setAttribute("data-state", state);
  pause.textContent = state === "running" ? "pause" : "resume";
  pause.setAttribute("aria-pressed", String(state !== "running"));
  (pause as HTMLButtonElement).disabled = state === "settled";
}

pause.addEventListener("click", () => set(pause.getAttribute("aria-pressed") === "true" ? "running" : "paused"));
document.getElementById("liquidar")!.addEventListener("click", () => set("settled"));
document.getElementById("abrir")!.addEventListener("click", () => {
  seconds = 0;
  paint();
  set("running");
});
// Quien pide menos movimiento ve el taxímetro quieto y decide si lo arranca.
set(matchMedia("(prefers-reduced-motion: reduce)").matches ? "paused" : "running");
