/** node bench/demosaic.ts <RAW files>: how close each method comes to the truth. */
import { Demosaic, planes } from "../src/develop/demosaic.ts";
import { bilinear, hamilton, malvar, zhangWu } from "./others.ts";
import { quality, truthFrom } from "./truth.ts";

const rcd = new Demosaic();
const methods = {
  bilinear,
  malvar,
  hamilton,
  zhangWu,
  ours: rcd.run.bind(rcd),
  mean: ((cfa, w, h, c, out) => {
    const a = planes(w * h);
    zhangWu(cfa, w, h, c, a);
    rcd.run(cfa, w, h, c, out);
    for (const k of ["r", "g", "b"] as const)
      for (let i = 0; i < w * h; i++) out[k][i] = (out[k][i]! + a[k][i]!) / 2;
  }) as typeof zhangWu,
};
const pattern = [0, 1, 1, 2];
const totals = new Map<string, number[]>();
for (const path of process.argv.slice(2)) {
  const t = truthFrom(path);
  const cfa = new Float32Array(t.w * t.h);
  for (let y = 0; y < t.h; y++)
    for (let x = 0; x < t.w; x++) {
      const i = y * t.w + x;
      cfa[i] = t.rgb[pattern[(y & 1) * 2 + (x & 1)]!]![i]!;
    }
  const row = [t.name.padEnd(18)];
  for (const [name, run] of Object.entries(methods)) {
    const out = planes(t.w * t.h);
    run(cfa, t.w, t.h, pattern, out);
    const start = performance.now();
    run(cfa, t.w, t.h, pattern, out);
    const ns = ((performance.now() - start) * 1e6) / (t.w * t.h);
    const q = quality(t, [out.r, out.g, out.b]);
    row.push(`${name} ${q.all.toFixed(2)}/${q.colour.toFixed(2)}`);
    const sum = totals.get(name) ?? [0, 0, 0, 0];
    [q.all, q.colour, ns, 1].forEach((v, k) => {
      sum[k] = sum[k]! + v;
    });
    totals.set(name, sum);
  }
  console.log(row.join("  "));
}
for (const [name, [all, colour, ns, n]] of totals as Map<string, [number, number, number, number]>)
  console.log(
    `${name.padEnd(10)} ${(all / n).toFixed(2)} dB, colour ${(colour / n).toFixed(2)} dB, ${(ns / n).toFixed(0)} ns a pixel`,
  );
