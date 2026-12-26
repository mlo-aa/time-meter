// Dibuja el arte de la pantalla de entrada: un reloj de arena sobre dunas, tramado en rojos.
// Original, generado por código. Uso: node brand/dither.mjs
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const W = 360, H = 480;
const bayer = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
// De oscuro a claro.
const inks = [[45, 3, 8], [122, 11, 19], [214, 31, 38], [255, 138, 128], [255, 244, 241]];

const clamp = (v) => Math.max(0, Math.min(1, v));
const noise = (x, y) => {
  const at = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
};
const cloud = (x, y) => noise(x / 34, y / 22) * 0.6 + noise(x / 13, y / 10) * 0.28 + noise(x / 5, y / 5) * 0.12;

/** Mitad del ancho del vidrio a la altura y; null fuera del reloj. */
const glass = (y) => {
  const t = (y - 262) / 128;
  return Math.abs(t) > 1 ? null : 7 + 80 * Math.sin((Math.abs(t) * Math.PI) / 2) ** 1.5 * (1 - Math.abs(t) ** 8 * 0.18);
};

function shade(x, y) {
  // Cielo, nubes y sol.
  let v = 0.18 + 0.42 * (y / H);
  const c = cloud(x, y) - 0.5 + Math.max(0, 1 - Math.hypot((x - 300) / 130, (y - 130) / 90)) * 0.45
    + Math.max(0, 1 - Math.hypot((x - 40) / 110, (y - 250) / 60)) * 0.4;
  if (c > 0.14) v = clamp(0.55 + (c - 0.14) * 2.2);
  const sun = Math.hypot(x - 78, y - 88);
  if (sun < 42) v = 0.98; else v += 0.22 * clamp(1 - (sun - 42) / 70);
  // Dunas, de atrás hacia adelante.
  for (const [top, amp, len, phase, light] of [[318, 26, 74, 0.4, 0.62], [362, 34, 96, 2.6, 0.4], [420, 22, 60, 4.2, 0.16]]) {
    const edge = top + amp * Math.sin(x / len + phase) + 5 * noise(x / 18, top);
    if (y > edge) v = clamp(light + 0.42 * clamp(1 - (y - edge) / 34) + (noise(x / 3, (y - edge) / 2) - 0.5) * 0.14);
  }
  // Reloj de arena: tapas, columnas, vidrio y arena.
  const dx = x - 180;
  const cap = (at) => Math.abs(y - at) < 11 && Math.abs(dx) < 108;
  if (cap(126) || cap(398)) return y % 22 < 8 ? 0.62 : 0.04;
  if (y > 137 && y < 387 && Math.abs(Math.abs(dx) - 97) < 5) return dx < 0 ? 0.42 : 0.05;
  const half = glass(y);
  if (half !== null) {
    const d = Math.abs(dx);
    if (d > half - 3.5 && d < half + 1) return 0.97;
    if (d < half) {
      v = 0.3 + v * 0.35;
      if (dx < 0 && d > half * 0.62 && d < half * 0.8) v += 0.35;
      const upper = y > 196 + (dx * dx) / 420 && y < 262;
      const pile = y > 330 + (d * d) / 190;
      if (upper || pile) v = 0.93 - (noise(x / 2, y / 2) * 0.3) - (d / half) * 0.16;
      if (d < 2 && y >= 260 && !pile) v = 0.98;
    }
  }
  return clamp(v);
}

const raw = Buffer.alloc((W + 1) * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const level = shade(x, y) * (inks.length - 1);
    const low = Math.floor(level);
    raw[y * (W + 1) + 1 + x] = Math.min(inks.length - 1, low + (level - low > (bayer[(y % 8) * 8 + (x % 8)] + 0.5) / 64 ? 1 : 0));
  }
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(W, 0);
head.writeUInt32BE(H, 4);
head.set([8, 3, 0, 0, 0], 8); // 8 bits, con paleta
writeFileSync(new URL("./reloj-rojo.png", import.meta.url), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("PLTE", Buffer.from(inks.flat())),
  chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
]));
