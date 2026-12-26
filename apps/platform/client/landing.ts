// La portada: vista previa que corre, historia por scroll y controles táctiles.
// Todo es un ejemplo a 60 USDC/h cobrados por minuto completo; no mueve dinero.
import { checkSignedIn } from "./signedin.ts";

void checkSignedIn();
const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const two = (n: number) => String(n).padStart(2, "0");
const clock = (s: number) => `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Arrastrar con dedo o mouse, o usar las flechas. `at` traduce el punto tocado a un valor. */
function slider(el: Element, step: number, get: () => number, set: (v: number) => void,
  at: (x: number, y: number, box: DOMRect) => number) {
  const move = (e: PointerEvent) => set(at(e.clientX, e.clientY, el.getBoundingClientRect()));
  el.addEventListener("pointerdown", (event) => {
    const e = event as PointerEvent;
    // El foco (y su contorno) queda para quien usa el teclado.
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    move(e);
  });
  el.addEventListener("pointermove", (event) => {
    if (el.hasPointerCapture((event as PointerEvent).pointerId)) move(event as PointerEvent);
  });
  el.addEventListener("keydown", (event) => {
    const e = event as KeyboardEvent;
    const sign = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
    if (!sign) return;
    e.preventDefault();
    set(get() + sign * step);
  });
}

// ---- vista previa del inicio ----
const taxi = $("taxi");
const dots = [...$("puntos").children];
const badge = taxi.querySelector(".bandera")!;
const pause = $<HTMLButtonElement>("pausa");
let seconds = Number(taxi.dataset.start);
let timer: ReturnType<typeof setInterval> | undefined;

function paint() {
  $("reloj").textContent = clock(seconds);
  $("monto").textContent = `$${Math.floor(seconds / 60)}.00`;
  const filled = Math.round((seconds / 3600) * dots.length);
  dots.forEach((dot, i) => dot.toggleAttribute("data-on", i < filled));
  $("puntos").setAttribute("aria-valuenow", String(seconds));
  $("puntos").setAttribute("aria-valuetext", clock(seconds));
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
  pause.disabled = state === "settled";
}

pause.addEventListener("click", () => set(pause.getAttribute("aria-pressed") === "true" ? "running" : "paused"));
$("liquidar").addEventListener("click", () => set("settled"));
$("abrir").addEventListener("click", () => {
  seconds = 0;
  paint();
  set("running");
});
slider($("puntos"), 60, () => seconds, (value) => {
  seconds = Math.round(clamp(value, 0, 3600));
  paint();
}, (x, _y, box) => ((x - box.left) / box.width) * 3600);
// Quien pide menos movimiento ve el taxímetro quieto y decide si lo arranca.
set(still ? "paused" : "running");

// ---- historia ----
const story = $("historia");
const steps = all("[data-paso]");
const panels = all("[data-panel]");
let minutes = 60;
let elapsed = 0;
let active = -1;
// Desde que la persona elige el tiempo, el scroll ya no se lo cambia.
let chosen = false;

function draw() {
  elapsed = clamp(elapsed, 0, minutes * 60);
  const charged = Math.floor(elapsed / 60);
  all("[data-tope]").forEach((n) => (n.textContent = String(minutes)));
  all("[data-reloj]").forEach((n) => (n.textContent = clock(elapsed)));
  all("[data-cobrado]").forEach((n) => (n.textContent = String(charged)));
  all("[data-devuelto]").forEach((n) => (n.textContent = String(minutes - charged)));
  $("aguja").setAttribute("transform", `rotate(${-130 + ((minutes - 5) / 55) * 260} 110 100)`);
  $("perilla").setAttribute("aria-valuenow", String(minutes));
  const ratio = elapsed / (minutes * 60);
  $("tirador").setAttribute("transform", `translate(0 ${132 * (1 - ratio)})`);
  $("relleno").setAttribute("y", String(176 - 168 * ratio));
  $("relleno").setAttribute("height", String(168 * ratio));
  $("deslizador").setAttribute("aria-valuemax", String(minutes * 60));
  $("deslizador").setAttribute("aria-valuenow", String(elapsed));
  $("deslizador").setAttribute("aria-valuetext", clock(elapsed));
  $("parte").style.width = active === 2 ? `${(charged / minutes) * 100}%` : "0%";
}

slider($("perilla"), 5, () => minutes, (value) => {
  const next = clamp(Math.round(value / 5) * 5, 5, 60);
  if (next !== minutes) navigator.vibrate?.(8);
  minutes = next;
  draw();
}, (x, y, box) => {
  // Ángulo desde arriba, con el centro de la perilla en (110, 100) del dibujo de 220×180.
  const scale = Math.min(box.width / 220, box.height / 180);
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2 + 10 * scale;
  const angle = (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
  return 5 + ((clamp(angle, -130, 130) + 130) / 260) * 55;
});
slider($("deslizador"), 60, () => elapsed, (value) => {
  chosen = true;
  elapsed = Math.round(value);
  draw();
}, (_x, y, box) => (1 - (y - box.top) / box.height) * minutes * 60);

/** El paso activo es el último que ya pasó la línea de lectura. */
function scrolled() {
  const line = innerHeight * (innerWidth <= 640 ? 0.68 : 0.6);
  let now = 0;
  steps.forEach((step, i) => {
    if (step.getBoundingClientRect().top < line) now = i;
  });
  const changed = now !== active;
  active = now;
  steps.forEach((step, i) => step.toggleAttribute("data-activo", i === active));
  panels.forEach((panel, i) => {
    panel.toggleAttribute("data-activo", i === active);
    panel.inert = i !== active;
  });
  if (active === 0 && !chosen) elapsed = 0;
  if (active === 1 && !chosen) {
    // Bajar la página hace correr el reloj, hasta un poco más de la mitad del tope.
    const box = steps[1].getBoundingClientRect();
    elapsed = Math.round(clamp((line - box.top) / (box.height * 0.8), 0, 1) * 32 * minutes) ;
  }
  // Si alguien salta directo al recibo, se muestra un ejemplo a media sesión.
  if (active === 2 && changed && !chosen && elapsed === 0) elapsed = 32 * minutes;
  draw();
}

story.classList.add("vivo");
let queued = false;
const onScroll = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    scrolled();
  });
};
addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", onScroll);
scrolled();
// Deja el tercer paso justo donde se lee: bajo la escena en el celular.
$("cerrar").addEventListener("click", () => {
  // El recibo sale de lo que se ve al apretar, no de lo que pase durante el desplazamiento.
  chosen = true;
  scrollBy({
    top: steps[2].getBoundingClientRect().top - (innerWidth <= 640 ? story.firstElementChild!.clientHeight : innerHeight * 0.25),
  });
});

// ---- tacto ----
const hero = document.querySelector<HTMLElement>(".heroe")!;
const light = (e: PointerEvent) => {
  const box = hero.getBoundingClientRect();
  hero.style.setProperty("--x", `${e.clientX - box.left}px`);
  hero.style.setProperty("--y", `${e.clientY - box.top}px`);
  hero.classList.add("tocado");
};
hero.addEventListener("pointermove", light);
hero.addEventListener("pointerdown", (e) => {
  light(e);
  if (still || (e.target as Element).closest("a,button")) return;
  const ring = document.createElement("span");
  ring.className = "onda";
  const box = hero.getBoundingClientRect();
  ring.style.left = `${e.clientX - box.left}px`;
  ring.style.top = `${e.clientY - box.top}px`;
  ring.addEventListener("animationend", () => ring.remove());
  hero.append(ring);
});
hero.addEventListener("pointerleave", () => hero.classList.remove("tocado"));

for (const card of all(".cuatro li")) {
  const release = () => {
    card.classList.remove("pulsado");
    card.style.removeProperty("--rx");
    card.style.removeProperty("--ry");
  };
  card.addEventListener("pointerdown", () => card.classList.add("pulsado"));
  card.addEventListener("pointerup", release);
  card.addEventListener("pointercancel", release);
  card.addEventListener("pointerleave", release);
  card.addEventListener("pointermove", (e) => {
    if (still || e.pointerType !== "mouse") return;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--rx", `${(0.5 - (e.clientY - box.top) / box.height) * 7}deg`);
    card.style.setProperty("--ry", `${((e.clientX - box.left) / box.width - 0.5) * 7}deg`);
  });
}

for (const button of all(".codigo .copiar")) {
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(button.closest(".codigo")!.querySelector("pre")!.textContent!);
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = "Copy"), 1500);
  });
}

// Lo que todavía no se ve entra al llegar.
if (!still) {
  const later = all(".usos h2, .cuatro li, .codigo, .contador .taxi").filter((n) => n.getBoundingClientRect().top > innerHeight);
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.replace("por-ver", "visto");
      seen.unobserve(target);
    }
  }, { threshold: 0.15 });
  document.body.classList.add("animar");
  for (const node of later) {
    node.classList.add("por-ver");
    seen.observe(node);
  }
}
