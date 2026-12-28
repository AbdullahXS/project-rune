/** node bench/xtrans.ts <Bayer RAW files>: X-Trans sampling of known pictures, put together again. */
import { type Planes, planes } from "../src/develop/demosaic.ts";
import { XTrans } from "../src/develop/xtrans.ts";
import { quality, truthFrom } from "./truth.ts";

const pattern = [
  1, 1, 0, 1, 1, 2, 1, 1, 2, 1, 1, 0, 2, 0, 1, 0, 2, 1, 1, 1, 2, 1, 1, 0, 1, 1, 0, 1, 1, 2, 0, 2, 1,
  2, 0, 1,
];
const plain = (cfa: Float32Array, w: number, h: number, c: ArrayLike<number>, out: Planes) => {
  const p = [out.r, out.g, out.b];
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const s = [0, 0, 0];
      const n = [0, 0, 0];
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++) {
          const k = c[((y + j) % 6) * 6 + ((x + i) % 6)]!;
          const wt = (3 - Math.abs(i)) * (3 - Math.abs(j));
          s[k] = s[k]! + wt * cfa[(y + j) * w + x + i]!;
          n[k] = n[k]! + wt;
        }
      const own = c[(y % 6) * 6 + (x % 6)]!;
      for (let k = 0; k < 3; k++) p[k]![y * w + x] = k === own ? cfa[y * w + x]! : s[k]! / n[k]!;
    }
};
const [one, three] = [new XTrans(1), new XTrans(3)];
const methods = { plain, one: one.run.bind(one), three: three.run.bind(three) };
const totals: Record<string, number[]> = {};
for (const path of process.argv.slice(2)) {
  const t = truthFrom(path);
  const cfa = new Float32Array(t.w * t.h);
  for (let y = 0; y < t.h; y++)
    for (let x = 0; x < t.w; x++)
      cfa[y * t.w + x] = t.rgb[pattern[(y % 6) * 6 + (x % 6)]!]![y * t.w + x]!;
  const row = [t.name.padEnd(18)];
  for (const [name, run] of Object.entries(methods)) {
    const out = planes(t.w * t.h);
    const start = performance.now();
    run(cfa, t.w, t.h, pattern, out);
    const ns = ((performance.now() - start) * 1e6) / (t.w * t.h);
    const q = quality(t, [out.r, out.g, out.b]);
    row.push(`${name} ${q.all.toFixed(2)}/${q.colour.toFixed(2)} ${ns.toFixed(0)}ns`);
    totals[name] = [q.all, q.colour, 1].map((v, k) => v + (totals[name]?.[k] ?? 0));
  }
  console.log(row.join("  "));
}
for (const [name, [a, c, n]] of Object.entries(totals) as [string, [number, number, number]][])
  console.log(name, (a / n).toFixed(2), (c / n).toFixed(2));
