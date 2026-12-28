/** node bench/noise.ts <RAW files>: noise of known strength added, then taken away. */
import { Demosaic, type Planes, planes } from "../src/develop/demosaic.ts";
import { Denoiser, type Noise } from "../src/develop/noise.ts";
import { quality, type Truth, truthFrom } from "./truth.ts";

const pattern = [0, 1, 1, 2];
const balance: [number, number, number] = [2, 1, 1.6];
let seed = 1;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed + 0.5) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
const noisy = (v: number, c: number, n: Noise) => {
  const raw = v / balance[c]!;
  return (raw + Math.sqrt(Math.max(0, raw) * n.shot + n.read) * gauss()) * balance[c]!;
};
const demosaic = new Demosaic();
const through = (level: number, n: Noise) => {
  const w = 160;
  const cfa = new Float32Array(w * w).map((_, i) =>
    noisy(level, pattern[(Math.floor(i / w) & 1) * 2 + ((i % w) & 1)]!, n),
  );
  const p = planes(w * w);
  demosaic.run(cfa, w, w, pattern, p);
  return { p, w, h: w };
};
const blurred = (p: Planes, w: number, h: number, s: number) => {
  const k = Array.from({ length: 9 }, (_, i) => Math.exp(-((i - 4) ** 2) / 2 / s / s));
  const sum = k.reduce((a, v) => a + v, 0);
  return [p.r, p.g, p.b].map((a) => {
    const t = new Float32Array(a.length);
    const o = new Float32Array(a.length);
    for (let y = 4; y < h - 4; y++)
      for (let x = 4; x < w - 4; x++) {
        let v = 0;
        for (let j = -4; j <= 4; j++) v += k[j + 4]! * a[y * w + x + j]!;
        t[y * w + x] = v / sum;
      }
    for (let y = 8; y < h - 8; y++)
      for (let x = 4; x < w - 4; x++) {
        let v = 0;
        for (let j = -4; j <= 4; j++) v += k[j + 4]! * t[(y + j) * w + x]!;
        o[y * w + x] = v / sum;
      }
    return o;
  });
};
const show = (t: Truth, p: Float32Array[]) => {
  const q = quality(t, p, 24);
  return `${q.all.toFixed(2)}/${q.colour.toFixed(2)}`;
};
for (const path of process.argv.slice(2)) {
  const t = truthFrom(path);
  for (const n of [
    { shot: 0.002, read: 4e-6 },
    { shot: 0.012, read: 8e-5 },
  ]) {
    const cfa = new Float32Array(t.w * t.h);
    for (let y = 0; y < t.h; y++)
      for (let x = 0; x < t.w; x++) {
        const c = pattern[(y & 1) * 2 + (x & 1)]!;
        cfa[y * t.w + x] = noisy(t.rgb[c]![y * t.w + x]!, c, n);
      }
    const p = planes(t.w * t.h);
    demosaic.run(cfa, t.w, t.h, pattern, p);
    const row = [t.name.padEnd(16), `shot ${n.shot}`, `noisy ${show(t, [p.r, p.g, p.b])}`];
    let best = [0, ""] as [number, string];
    for (const s of [0.6, 0.8, 1, 1.4, 2]) {
      const b = blurred(p, t.w, t.h, s);
      const q = quality(t, b, 24);
      if (q.all > best[0]) best = [q.all, `blur ${show(t, b)}`];
    }
    row.push(best[1]);
    const d = new Denoiser(n, through);
    for (const [l, c] of [
      [0.35, 0.5],
      [0.5, 0.5],
      [0.65, 0.5],
      [0.5, 0.35],
      [0.5, 0.7],
      [0.5, 1],
    ] as const) {
      const q = { r: p.r.slice(), g: p.g.slice(), b: p.b.slice() };
      const start = performance.now();
      d.run(q, t.w, t.h, l, c);
      row.push(
        `${l}/${c}: ${show(t, [q.r, q.g, q.b])} ${(((performance.now() - start) * 1e6) / t.w / t.h).toFixed(0)}ns`,
      );
    }
    console.log(row.join("  "));
  }
}
