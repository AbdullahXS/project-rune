/** Photographs whose every pixel is known in all three colours: RAW files made four times smaller. */
import { readFileSync } from "node:fs";
import { openRaw } from "../src/open.ts";

export interface Truth {
  name: string;
  w: number;
  h: number;
  rgb: [Float32Array, Float32Array, Float32Array];
}

/** `by` pixels in each direction become one, each colour from its own samples. */
export function truthFrom(path: string, by = 4): Truth {
  const p = openRaw(new Uint8Array(readFileSync(path)));
  const w = Math.floor(p.active.width / by) & ~1;
  const h = Math.floor(p.active.height / by) & ~1;
  const balance = p.colour.balance ?? [2, 1, 1.5];
  const rgb = [0, 1, 2].map(() => new Float32Array(w * h)) as Truth["rgb"];
  const m = p.mosaic!;
  const black = p.black.values[0]!;
  const sum = new Float64Array(3);
  const n = new Float64Array(3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      sum.fill(0);
      n.fill(0);
      for (let j = 0; j < by; j++) {
        for (let i = 0; i < by; i++) {
          const sy = p.active.y + y * by + j;
          const sx = p.active.x + x * by + i;
          const c = m.colours[(sy % m.height) * m.width + (sx % m.width)]!;
          sum[c] = sum[c]! + p.samples[sy * p.width + sx]!;
          n[c] = n[c]! + 1;
        }
      }
      for (let c = 0; c < 3; c++) {
        const v = ((sum[c]! / n[c]! - black) / (p.white - black)) * balance[c]!;
        rgb[c]![y * w + x] = Math.max(0, Math.min(1, v));
      }
    }
  }
  return { name: `${p.camera.model}`, w, h, rgb };
}

/** Signal to noise over all colours, in dB, on values as the eye weighs them (square root). */
export function quality(
  truth: Truth,
  made: ArrayLike<number>[],
  edge = 16,
): { all: number; colour: number } {
  let all = 0;
  let colour = 0;
  let n = 0;
  const root = (v: number) => Math.sqrt(v < 0 ? 0 : v > 1 ? 1 : v);
  for (let y = edge; y < truth.h - edge; y++) {
    for (let x = edge; x < truth.w - edge; x++) {
      const i = y * truth.w + x;
      const e = [0, 1, 2].map((c) => root(made[c]![i]!) - root(truth.rgb[c]![i]!)) as [
        number,
        number,
        number,
      ];
      all += e[0] ** 2 + e[1] ** 2 + e[2] ** 2;
      // What is wrong between the colours, not in lightness: false colour.
      colour += (e[0] - e[1]) ** 2 + (e[2] - e[1]) ** 2;
      n++;
    }
  }
  return { all: -10 * Math.log10(all / n / 3), colour: -10 * Math.log10(colour / n / 2) };
}
