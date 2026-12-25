const taxi = document.getElementById("taxi")!;
const frames: [string, string][] = JSON.parse(taxi.dataset.frames!);
const amount = document.getElementById("monto")!;
const time = document.getElementById("reloj")!;
const button = document.getElementById("pausa")!;
let index = Number(taxi.dataset.start);
let timer: ReturnType<typeof setInterval> | undefined;

function run(on: boolean) {
  clearInterval(timer);
  if (on) {
    timer = setInterval(() => {
      index = (index + 1) % frames.length;
      [time.textContent, amount.textContent] = frames[index];
    }, 400);
  }
  button.textContent = on ? "Pausar demostración" : "Reanudar demostración";
  button.setAttribute("aria-pressed", String(!on));
  taxi.querySelector(".bandera")!.textContent = on ? "Corriendo" : "En pausa";
}
button.addEventListener("click", () => run(button.getAttribute("aria-pressed") === "true"));
// Quien pide menos movimiento ve el taxímetro quieto y decide si lo arranca.
run(!matchMedia("(prefers-reduced-motion: reduce)").matches);
