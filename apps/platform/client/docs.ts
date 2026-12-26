import { checkSignedIn } from "./signedin.ts";

void checkSignedIn();
// En pantallas anchas el menú va siempre abierto; en celular empieza cerrado.
const wide = matchMedia("(min-width: 56rem)");
const menu = document.querySelector<HTMLDetailsElement>(".menu")!;
const fit = () => (menu.open = wide.matches);
wide.addEventListener("change", fit);
fit();

for (const pre of document.querySelectorAll("pre")) {
  const button = Object.assign(document.createElement("button"), {
    type: "button", className: "copiar", textContent: "Copy",
  });
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(pre.querySelector("code")!.textContent!);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Failed";
    }
    setTimeout(() => (button.textContent = "Copy"), 1500);
  });
  pre.append(button);
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy!);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Failed";
    }
    setTimeout(() => (button.textContent = label), 1500);
  });
}

interface Entry { title: string; url: string; text: string }
const input = document.getElementById("buscar") as HTMLInputElement;
const list = document.getElementById("resultados")!;
const empty = document.getElementById("sin-resultados")!;
let index: Promise<Entry[]> | undefined;
const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

input.addEventListener("input", async () => {
  const words = plain(input.value).split(/\s+/).filter(Boolean);
  let entries: Entry[];
  try {
    entries = await (index ??= fetch("/search.json").then((r) => (r.ok ? r.json() : Promise.reject())));
  } catch {
    index = undefined;
    empty.textContent = "Search could not load.";
    empty.hidden = false;
    return;
  }
  const found = words.length
    ? entries.filter((e) => words.every((w) => plain(`${e.title} ${e.text}`).includes(w))).slice(0, 6)
    : [];
  list.replaceChildren(...found.map((e) => {
    const item = document.createElement("li");
    item.append(Object.assign(document.createElement("a"), { href: e.url, textContent: e.title }));
    return item;
  }));
  empty.hidden = !words.length || found.length > 0;
});
