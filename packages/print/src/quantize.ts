/** Palettes of up to 256 colours by median cut, and dithering to them. */
import type { Raster } from "./bytes.ts";

export type Dither = "none" | "diffusion" | "ordered";

export interface Palette {
  /** RGB triples. */
  colours: Uint8Array;
  size: number;
  /** Index that means see-through, or -1. */
  transparent: number;
}

/** Below this a pixel counts as see-through where a format has only on and off. */
export const ALPHA_CUT = 128;

/** Counts colours in 5 bits a channel, keeping their true means. */
export class Histogram {
  private readonly counts = new Float64Array(32768);
  private readonly sums = new Float64Array(32768 * 3);
  transparent = false;

  add({ data }: Raster): void {
    for (let i = 0; i < data.length; i += 4) {
      if ((data[i + 3] as number) < ALPHA_CUT) {
        this.transparent = true;
        continue;
      }
      const r = data[i] as number;
      const g = data[i + 1] as number;
      const b = data[i + 2] as number;
      const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      this.counts[k] = (this.counts[k] as number) + 1;
      this.sums[k * 3] = (this.sums[k * 3] as number) + r;
      this.sums[k * 3 + 1] = (this.sums[k * 3 + 1] as number) + g;
      this.sums[k * 3 + 2] = (this.sums[k * 3 + 2] as number) + b;
    }
  }

  palette(max = 256): Palette {
    const room = Math.max(2, Math.min(256, Math.floor(max))) - (this.transparent ? 1 : 0);
    type Entry = { c: [number, number, number]; n: number };
    const all: Entry[] = [];
    for (let k = 0; k < 32768; k++) {
      const n = this.counts[k] as number;
      if (n) {
        all.push({
          n,
          c: [
            (this.sums[k * 3] as number) / n,
            (this.sums[k * 3 + 1] as number) / n,
            (this.sums[k * 3 + 2] as number) / n,
          ],
        });
      }
    }
    const spread = (box: Entry[]) => {
      let axis = 0;
      let range = -1;
      let weight = 0;
      for (const e of box) weight += e.n;
      for (let c = 0; c < 3; c++) {
        let lo = 255;
        let hi = 0;
        for (const e of box) {
          lo = Math.min(lo, e.c[c] as number);
          hi = Math.max(hi, e.c[c] as number);
        }
        if (hi - lo > range) {
          range = hi - lo;
          axis = c;
        }
      }
      return { box, axis, score: box.length > 1 ? range * Math.sqrt(weight) : -1, weight };
    };
    const boxes = all.length ? [spread(all)] : [];
    while (boxes.length < room) {
      let best = -1;
      for (let i = 0; i < boxes.length; i++) {
        const score = boxes[i]!.score;
        if (score >= 0 && (best < 0 || score > boxes[best]!.score)) best = i;
      }
      if (best < 0) break;
      const { box, axis, weight } = boxes[best]!;
      box.sort((a, b) => a.c[axis]! - b.c[axis]!);
      let seen = 0;
      let cut = 0;
      while (cut < box.length - 1 && seen < weight / 2) seen += box[cut++]!.n;
      cut = Math.max(1, cut);
      boxes.splice(best, 1, spread(box.slice(0, cut)), spread(box.slice(cut)));
    }
    const size = Math.max(2, boxes.length + (this.transparent ? 1 : 0));
    const colours = new Uint8Array(size * 3);
    boxes.forEach(({ box, weight }, i) => {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (const e of box) sum += e.c[c]! * e.n;
        colours[i * 3 + c] = Math.round(sum / weight);
      }
    });
    return { colours, size, transparent: this.transparent ? boxes.length : -1 };
  }
}

const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

/** One index a pixel. Ordered dithering is steady from frame to frame; diffusion is finer. */
export function indexPixels(raster: Raster, palette: Palette, dither: Dither): Uint8Array {
  const { width, height, data } = raster;
  const { colours, transparent } = palette;
  const usable = transparent >= 0 ? transparent : palette.size;
  const cache = new Int16Array(32768).fill(-1);
  const nearest = (r: number, g: number, b: number) => {
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let found = cache[k] as number;
    if (found >= 0) return found;
    let best = Number.POSITIVE_INFINITY;
    found = 0;
    for (let i = 0; i < usable; i++) {
      const dr = ((r & ~7) | 4) - (colours[i * 3] as number);
      const dg = ((g & ~7) | 4) - (colours[i * 3 + 1] as number);
      const db = ((b & ~7) | 4) - (colours[i * 3 + 2] as number);
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < best) {
        best = d;
        found = i;
      }
    }
    cache[k] = found;
    return found;
  };
  const exact = new Map<number, number>();
  for (let i = 0; i < usable; i++) {
    exact.set((colours[i * 3]! << 16) | (colours[i * 3 + 1]! << 8) | colours[i * 3 + 2]!, i);
  }
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  const out = new Uint8Array(width * height);
  const rows = [new Float32Array((width + 2) * 3), new Float32Array((width + 2) * 3)];
  for (let y = 0; y < height; y++) {
    const here = rows[y & 1]!;
    const below = rows[(y & 1) ^ 1]!;
    below.fill(0);
    const right = y % 2 === 0 ? 1 : -1;
    for (let step = 0; step < width; step++) {
      const x = right > 0 ? step : width - 1 - step;
      const p = y * width + x;
      if (transparent >= 0 && (data[p * 4 + 3] as number) < ALPHA_CUT) {
        out[p] = transparent;
        continue;
      }
      const r = data[p * 4] as number;
      const g = data[p * 4 + 1] as number;
      const b = data[p * 4 + 2] as number;
      // A colour that is in the palette stays itself: flat areas and letters stay clean.
      const same = exact.get((r << 16) | (g << 8) | b);
      if (same !== undefined) {
        out[p] = same;
        continue;
      }
      if (dither === "none") out[p] = nearest(r, g, b);
      else if (dither === "ordered") {
        const n = (BAYER[(y & 7) * 8 + (x & 7)]! / 64 - 0.5) * 32;
        out[p] = nearest(clamp(r + n), clamp(g + n), clamp(b + n));
      } else {
        const at = (x + 1) * 3;
        const wanted = [r + here[at]!, g + here[at + 1]!, b + here[at + 2]!];
        const i = nearest(clamp(wanted[0]!), clamp(wanted[1]!), clamp(wanted[2]!));
        out[p] = i;
        for (let c = 0; c < 3; c++) {
          const error = Math.max(-64, Math.min(64, wanted[c]! - colours[i * 3 + c]!));
          const ahead = (x + 1 + right) * 3 + c;
          const behind = (x + 1 - right) * 3 + c;
          here[ahead] = here[ahead]! + (error * 7) / 16;
          below[behind] = below[behind]! + (error * 3) / 16;
          below[at + c] = below[at + c]! + (error * 5) / 16;
          below[ahead] = below[ahead]! + error / 16;
        }
      }
    }
    here.fill(0);
  }
  return out;
}
