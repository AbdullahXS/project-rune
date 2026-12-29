/**
 * Shadow, outline and glow of a layer. They are kept among its filters, but follow other rules:
 * all of them look at the finished shape of the layer, with its other filters and its mask, and
 * none looks at another. From below: shadows, glows, the layer, outlines.
 */
import { hexToRgb } from "../adjust.ts";
import { between, type Space } from "../icc.ts";
import { gaussian } from "./blur.ts";
import type { Effect } from "./effect-types.ts";
import type { Place } from "./index.ts";

const INF = 1e20;
/** Squared distances to the nearest seed, exactly (Felzenszwalb and Huttenlocher), in place. */
function distances(grid: Float64Array, width: number, height: number): void {
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const v = new Uint32Array(n);
  const z = new Float64Array(n + 1);
  const run = (from: number, step: number, length: number) => {
    for (let i = 0; i < length; i++) f[i] = grid[from + i * step] as number;
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < length; q++) {
      let s: number;
      do {
        const r = v[k] as number;
        s = ((f[q] as number) - (f[r] as number) + q * q - r * r) / (q - r) / 2;
      } while (s <= (z[k] as number) && --k > -1);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < length; q++) {
      while ((z[k + 1] as number) < q) k++;
      const r = v[k] as number;
      grid[from + q * step] = (f[r] as number) + (q - r) * (q - r);
    }
  };
  for (let x = 0; x < width; x++) run(x, width, height);
  for (let y = 0; y < height; y++) run(y * width, 1, width);
}

/** How far each pixel lies outside the shape: below 0 inside, 0 on its edge. */
function edgeDistance(shape: Float32Array, width: number, height: number): Float32Array {
  const outer = new Float64Array(shape.length);
  const inner = new Float64Array(shape.length);
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i] as number;
    // Half covered pixels lie on the edge, others a part of a pixel beside it.
    const d = 0.5 - a;
    outer[i] = a >= 1 ? 0 : a <= 0 ? INF : Math.max(0, d) ** 2;
    inner[i] = a >= 1 ? INF : a <= 0 ? 0 : Math.max(0, -d) ** 2;
  }
  distances(outer, width, height);
  distances(inner, width, height);
  const out = new Float32Array(shape.length);
  for (let i = 0; i < out.length; i++) {
    const o = Math.sqrt(outer[i] as number);
    const n = Math.sqrt(inner[i] as number);
    // Counted from the middle of a pixel; the edge lies half a pixel further.
    out[i] = o > 0 ? o - 0.5 : 0.5 - n;
  }
  return out;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** `px`: straight RGBA, 0 to 1, in place. */
export function runEffects(
  list: readonly Effect[],
  px: Float32Array,
  at: Place,
  space: Space = "srgb",
): void {
  const on = list.filter((f) => f.on && f.opacity > 0);
  if (on.length === 0) return;
  const { width, height, scale } = at;
  const count = width * height;
  const shape = new Float32Array(count);
  for (let i = 0; i < count; i++) shape[i] = px[i * 4 + 3] as number;
  // Colour times cover, from the bottom up.
  const sum = new Float32Array(px.length);
  const lay = (r: number, g: number, b: number, a: number, o: number) => {
    const rest = 1 - a;
    sum[o] = r * a + (sum[o] as number) * rest;
    sum[o + 1] = g * a + (sum[o + 1] as number) * rest;
    sum[o + 2] = b * a + (sum[o + 2] as number) * rest;
    sum[o + 3] = a + (sum[o + 3] as number) * rest;
  };
  const colourOf = (hex: string) => {
    const bytes = Uint8ClampedArray.from([...hexToRgb(hex).map((v) => v * 255), 255]);
    between("srgb", space)?.(bytes);
    return [bytes[0], bytes[1], bytes[2]].map((v) => (v as number) / 255) as [
      number,
      number,
      number,
    ];
  };
  const tint = (cover: (i: number) => number, f: Effect) => {
    const [r, g, b] = colourOf(f.color);
    for (let i = 0; i < count; i++) {
      const a = clamp(cover(i)) * f.opacity;
      if (a > 0) lay(r, g, b, a, i * 4);
    }
  };
  for (const f of on) {
    if (f.type !== "shadow") continue;
    const turn = (f.angle * Math.PI) / 180;
    // Away from the light, which comes from `angle`.
    const dx = Math.round(-Math.cos(turn) * f.distance * scale);
    const dy = Math.round(Math.sin(turn) * f.distance * scale);
    const moved = new Float32Array(count);
    for (let y = 0; y < height; y++) {
      const row = Math.max(0, Math.min(height - 1, y - dy)) * width;
      for (let x = 0; x < width; x++) {
        moved[y * width + x] = shape[row + Math.max(0, Math.min(width - 1, x - dx))] as number;
      }
    }
    gaussian(moved, width, height, (f.size * scale) / 2, 1);
    tint((i) => moved[i] as number, f);
  }
  for (const f of on) {
    if (f.type !== "glow") continue;
    const soft = shape.slice();
    gaussian(soft, width, height, (f.size * scale) / 2, 1);
    // Twice as strong as a plain blur, so that it is full right at the edge.
    tint((i) => (soft[i] as number) * 2, f);
  }
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    const a = shape[i] as number;
    if (a > 0) lay(px[o] as number, px[o + 1] as number, px[o + 2] as number, a, o);
  }
  let far: Float32Array | null = null;
  for (const f of on) {
    if (f.type !== "outline") continue;
    far ??= edgeDistance(shape, width, height);
    const d = far;
    const size = f.size * scale;
    const [from, to] =
      f.position === "outside"
        ? [0, size]
        : f.position === "inside"
          ? [-size, 0]
          : [-size / 2, size / 2];
    tint((i) => {
      const v = d[i] as number;
      return clamp(to - v + 0.5) - clamp(from - v + 0.5);
    }, f);
  }
  for (let o = 0; o < px.length; o += 4) {
    const a = sum[o + 3] as number;
    px[o + 3] = a;
    if (a <= 0) continue;
    px[o] = (sum[o] as number) / a;
    px[o + 1] = (sum[o + 1] as number) / a;
    px[o + 2] = (sum[o + 2] as number) / a;
  }
}
