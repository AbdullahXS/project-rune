/** node bench/sharpen.ts <RAW files>: known pictures blurred like a lens does, with noise, and brought back. */
import { type Planes, planes } from "../src/develop/demosaic.ts";
import { Sharpener } from "../src/develop/sharpen.ts";
import { quality, type Truth, truthFrom } from "./truth.ts";

let seed = 1;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed + 0.5) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
function blur(a: Float32Array, w: number, h: number, s: number): Float32Array {
  const k = Array.from({ length: 7 }, (_, i) => Math.exp(-((i - 3) ** 2) / 2 / s / s));
  const sum = k.reduce((x, v) => x + v, 0);
  const t = a.slice();
  const o = a.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 3; x < w - 3; x++) {
      let v = 0;
      for (let j = -3; j <= 3; j++) v += k[j + 3]! * a[y * w + x + j]!;
      t[y * w + x] = v / sum;
    }
  }
  for (let y = 3; y < h - 3; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let j = -3; j <= 3; j++) v += k[j + 3]! * t[(y + j) * w + x]!;
      o[y * w + x] = v / sum;
    }
  }
  return o;
}
/** The simple way: adds the difference to a blurred copy. */
function unsharp(p: Planes, w: number, h: number, s: number, much: number): Planes {
  const light = p.r.map((r, i) => 0.25 * r + 0.5 * p.g[i]! + 0.25 * p.b[i]!);
  const low = blur(light, w, h, s);
  const f = light.map((v, i) => Math.max(0.2, 1 + (much * (v - low[i]!)) / Math.max(1e-6, v)));
  return {
    r: p.r.map((v, i) => v * f[i]!),
    g: p.g.map((v, i) => v * f[i]!),
    b: p.b.map((v, i) => v * f[i]!),
  };
}
const score = (t: Truth, p: Planes) => quality(t, [p.r, p.g, p.b], 24).all;
for (const path of process.argv.slice(2)) {
  const t = truthFrom(path);
  const n = t.w * t.h;
  for (const [s, shot] of [
    [0.6, 1e-5],
    [0.75, 1e-5],
    [0.75, 3e-4],
  ] as const) {
    const p = planes(n);
    [p.r, p.g, p.b].forEach((a, c) => {
      const soft = blur(t.rgb[c]!, t.w, t.h, s);
      for (let i = 0; i < n; i++)
        a[i] = Math.max(0, soft[i]! + Math.sqrt(Math.max(0, soft[i]!) * shot) * gauss());
    });
    let best = [0, ""] as [number, string];
    for (const r of [0.6, 1, 1.5]) {
      for (const m of [0.3, 0.6, 1, 1.5, 2.2]) {
        const v = score(t, unsharp(p, t.w, t.h, r, m));
        if (v > best[0]) best = [v, `${r}/${m}`];
      }
    }
    const row = [
      t.name.padEnd(16),
      `blur ${s} noise ${shot}`,
      `as is ${score(t, p).toFixed(2)}`,
      `best unsharp ${best[0].toFixed(2)} (${best[1]})`,
    ];
    for (const [much, rounds] of [
      [0.67, 3],
      [1, 2],
      [1, 3],
    ] as const) {
      const q = { r: p.r.slice(), g: p.g.slice(), b: p.b.slice() };
      const start = performance.now();
      new Sharpener().run(q, t.w, t.h, much, (v) => v * shot * 0.4, 0.75, rounds);
      row.push(
        `${much}x${rounds}: ${score(t, q).toFixed(2)} ${(((performance.now() - start) * 1e6) / n).toFixed(0)}ns`,
      );
    }
    console.log(row.join("  "));
  }
}
