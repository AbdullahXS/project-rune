/** Filters that stay editable: a layer keeps its pixels and these descriptions. */
import { z } from "zod";
import { luma } from "../adjust.ts";
import { speckle } from "../blend.ts";
import { gaussian, lens, motion, premultiply, unpremultiply } from "./blur.ts";

const amount = z.number().min(0).max(1);
const signed = z.number().min(-1).max(1);
const on = z.boolean();
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const FilterSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("gaussian"), on, radius: z.number().min(0).max(250) }),
  z.strictObject({
    type: z.literal("motion"),
    on,
    angle: z.number().min(-180).max(180),
    distance: z.number().min(0).max(500),
  }),
  z.strictObject({
    type: z.literal("lens"),
    on,
    radius: z.number().min(0).max(80),
    highlights: amount,
  }),
  z.strictObject({
    type: z.literal("unsharp"),
    on,
    amount: z.number().min(0).max(5),
    radius: z.number().min(0.1).max(100),
    threshold: amount,
  }),
  z.strictObject({
    type: z.literal("highpass"),
    on,
    amount: z.number().min(0).max(2),
    radius: z.number().min(0.1).max(100),
  }),
  z.strictObject({ type: z.literal("noise"), on, amount, mono: z.boolean() }),
  z.strictObject({ type: z.literal("denoise"), on, strength: amount, colour: amount }),
  z.strictObject({ type: z.literal("median"), on, radius: z.number().int().min(1).max(30) }),
  z.strictObject({
    type: z.literal("vignette"),
    on,
    amount: signed,
    size: amount,
    softness: amount,
    /** 0 follows the picture's shape, 1 is a circle. */
    roundness: amount,
  }),
  z.strictObject({ type: z.literal("clarity"), on, amount: signed }),
  // Effects of the layer: effects.ts.
  z.strictObject({
    type: z.literal("shadow"),
    on,
    color,
    opacity: amount,
    /** Where the light comes from, counted from the right, against the clock. */
    angle: z.number().min(-180).max(180),
    distance: z.number().min(0).max(500),
    size: z.number().min(0).max(250),
  }),
  z.strictObject({
    type: z.literal("glow"),
    on,
    color,
    opacity: amount,
    size: z.number().min(0).max(250),
  }),
  z.strictObject({
    type: z.literal("outline"),
    on,
    color,
    opacity: amount,
    size: z.number().min(0).max(250),
    position: z.enum(["outside", "centre", "inside"]),
  }),
]);
export type Filter = z.infer<typeof FilterSchema>;
export type FilterType = Filter["type"];

export const FILTER_NAMES: Record<FilterType, string> = {
  gaussian: "Gaussian blur",
  motion: "Motion blur",
  lens: "Lens blur",
  unsharp: "Unsharp mask",
  highpass: "High-pass sharpen",
  noise: "Add noise",
  denoise: "Reduce noise",
  median: "Median",
  vignette: "Vignette",
  clarity: "Clarity",
  shadow: "Shadow",
  glow: "Glow",
  outline: "Outline",
};

export function newFilter(type: FilterType): Filter {
  const on = true;
  switch (type) {
    case "gaussian":
      return { type, on, radius: 5 };
    case "motion":
      return { type, on, angle: 0, distance: 30 };
    case "lens":
      return { type, on, radius: 12, highlights: 0.3 };
    case "unsharp":
      return { type, on, amount: 1, radius: 1.5, threshold: 0 };
    case "highpass":
      return { type, on, amount: 1, radius: 2 };
    case "noise":
      return { type, on, amount: 0.1, mono: true };
    case "denoise":
      return { type, on, strength: 0.4, colour: 0.5 };
    case "median":
      return { type, on, radius: 2 };
    case "vignette":
      return { type, on, amount: -0.5, size: 0.5, softness: 0.6, roundness: 0 };
    case "clarity":
      return { type, on, amount: 0.4 };
    case "shadow":
      return { type, on, color: "#000000", opacity: 0.5, angle: 120, distance: 8, size: 12 };
    case "glow":
      return { type, on, color: "#ffe9a8", opacity: 0.8, size: 24 };
    case "outline":
      return { type, on, color: "#ffffff", opacity: 1, size: 4, position: "outside" };
  }
}

/** Where a buffer lies, for filters that depend on it. */
export interface Place {
  /** Of the first pixel, at this scale. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Size of one full-size pixel here: 1, or less in a preview. */
  scale: number;
  /** The whole picture, at this scale. */
  fullWidth: number;
  fullHeight: number;
}

const clarityRadius = (fullWidth: number, fullHeight: number) =>
  Math.max(2, Math.max(fullWidth, fullHeight) * 0.02);

/** How far around a pixel a filter looks, in pixels at this scale. */
export function reach(f: Filter, at: Pick<Place, "scale" | "fullWidth" | "fullHeight">): number {
  if (!f.on) return 0;
  const { scale } = at;
  switch (f.type) {
    case "gaussian":
    case "unsharp":
    case "highpass":
      return Math.ceil(f.radius * scale * 3.5) + 1;
    case "shadow":
      return Math.ceil((f.distance + f.size * 1.75) * scale) + 2;
    case "glow":
      return Math.ceil(f.size * scale * 1.75) + 1;
    case "outline":
      return Math.ceil(f.size * scale) + 2;
    case "motion":
      return Math.ceil((f.distance * scale) / 2) + 1;
    case "lens":
      return Math.ceil(f.radius * scale) + 1;
    case "median":
      return Math.max(1, Math.round(f.radius * scale));
    case "denoise":
      return 3;
    case "clarity":
      return Math.ceil(clarityRadius(at.fullWidth, at.fullHeight) * 3);
    default:
      return 0;
  }
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function blurred(px: Float32Array, at: Place, sigma: number): Float32Array {
  const copy = px.slice();
  premultiply(copy);
  gaussian(copy, at.width, at.height, sigma);
  unpremultiply(copy);
  return copy;
}

function median(px: Float32Array, { width, height }: Place, r: number) {
  const half = ((2 * r + 1) ** 2 + 1) / 2;
  const bytes = Uint8ClampedArray.from(px, (v) => v * 255);
  const counts = new Uint16Array(256);
  const row = (y: number) => (y < 0 ? 0 : y >= height ? height - 1 : y) * width;
  const col = (x: number) => (x < 0 ? 0 : x >= width ? width - 1 : x);
  for (let c = 0; c < 4; c++) {
    for (let y = 0; y < height; y++) {
      counts.fill(0);
      const add = (x: number, by: number) => {
        for (let j = -r; j <= r; j++) {
          const v = bytes[(row(y + j) + col(x)) * 4 + c] as number;
          counts[v] = (counts[v] as number) + by;
          if (v < middle) below += by;
        }
      };
      let middle = 0;
      let below = 0;
      for (let x = -r; x <= r; x++) add(x, 1);
      for (let x = 0; x < width; x++) {
        // `below` counts the values under `middle`; move until the half lies in it.
        while (below >= half) {
          middle--;
          below -= counts[middle] as number;
        }
        while (below + (counts[middle] as number) < half) {
          below += counts[middle] as number;
          middle++;
        }
        px[(y * width + x) * 4 + c] = middle / 255;
        add(x + r + 1, 1);
        add(x - r, -1);
      }
    }
  }
}

/** Averages neighbours that look alike; brightness and colour each with their own tolerance. */
function denoise(px: Float32Array, at: Place, strength: number, colour: number) {
  const { width, height } = at;
  const from = px.slice();
  const y0 = new Float32Array(width * height);
  const cb = new Float32Array(width * height);
  const cr = new Float32Array(width * height);
  for (let p = 0, i = 0; p < y0.length; p++, i += 4) {
    const l = luma(from[i] as number, from[i + 1] as number, from[i + 2] as number);
    y0[p] = l;
    cb[p] = (from[i + 2] as number) - l;
    cr[p] = (from[i] as number) - l;
  }
  const near: [number, number, number][] = [];
  for (let j = -3; j <= 3; j++)
    for (let i = -3; i <= 3; i++) near.push([i, j, Math.exp(-(i * i + j * j) / 8)]);
  const light = 1 / Math.max(1e-6, 2 * (strength * 0.16) ** 2);
  const tone = 1 / Math.max(1e-6, 2 * (colour * 0.3) ** 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const l = y0[p] as number;
      const b = cb[p] as number;
      const r = cr[p] as number;
      let ls = 0;
      let lw = 0;
      let bs = 0;
      let rs = 0;
      let cw = 0;
      for (const [i, j, w] of near) {
        const qx = x + i;
        const qy = y + j;
        if (qx < 0 || qy < 0 || qx >= width || qy >= height) continue;
        const q = qy * width + qx;
        const dl = (y0[q] as number) - l;
        const db = (cb[q] as number) - b;
        const dr = (cr[q] as number) - r;
        const a = w * Math.exp(-dl * dl * light);
        ls += (y0[q] as number) * a;
        lw += a;
        const c = w * Math.exp(-(db * db + dr * dr + dl * dl * 0.25) * tone);
        bs += (cb[q] as number) * c;
        rs += (cr[q] as number) * c;
        cw += c;
      }
      const nl = strength > 0 ? ls / lw : l;
      const nb = colour > 0 ? bs / cw : b;
      const nr = colour > 0 ? rs / cw : r;
      const o = p * 4;
      px[o] = clamp(nl + nr);
      px[o + 2] = clamp(nl + nb);
      px[o + 1] = clamp(nl - (0.2126 * nr + 0.0722 * nb) / 0.7152);
    }
  }
}

/** Runs one filter over RGBA pixels (0 to 1, colour not multiplied by opacity), in place. */
export function runFilter(f: Filter, px: Float32Array, at: Place): void {
  if (!f.on) return;
  const { width, height, scale } = at;
  const all = (body: (i: number, p: number) => void) => {
    for (let i = 0, p = 0; i < px.length; i += 4, p++) if ((px[i + 3] as number) > 0) body(i, p);
  };
  const premultiplied = (run: () => void) => {
    premultiply(px);
    run();
    unpremultiply(px);
  };
  switch (f.type) {
    case "gaussian":
      premultiplied(() => gaussian(px, width, height, f.radius * scale));
      return;
    case "motion":
      premultiplied(() => motion(px, width, height, f.angle, f.distance * scale));
      return;
    case "lens":
      premultiplied(() => lens(px, width, height, f.radius * scale, f.highlights));
      return;
    case "unsharp": {
      const soft = blurred(px, at, f.radius * scale);
      all((i) => {
        for (let c = i; c < i + 3; c++) {
          const d = (px[c] as number) - (soft[c] as number);
          if (Math.abs(d) >= f.threshold) px[c] = clamp((px[c] as number) + d * f.amount);
        }
      });
      return;
    }
    case "highpass": {
      const soft = blurred(px, at, f.radius * scale);
      all((i) => {
        for (let c = i; c < i + 3; c++) {
          const b = px[c] as number;
          const s = clamp(0.5 + (b - (soft[c] as number)) * f.amount);
          px[c] = b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
        }
      });
      return;
    }
    case "noise":
      all((i, p) => {
        const x = at.x + (p % width);
        const y = at.y + ((p / width) | 0);
        for (let c = 0; c < 3; c++) {
          const o = f.mono ? 0 : c * 7919;
          // Two even numbers added have a peak in the middle, close enough to film grain.
          const n = speckle(x + o, y) + speckle(x + o, y + 104729) - 1;
          px[i + c] = clamp((px[i + c] as number) + n * f.amount);
        }
      });
      return;
    case "denoise":
      denoise(px, at, f.strength, f.colour);
      return;
    case "median":
      premultiplied(() => median(px, at, Math.max(1, Math.round(f.radius * scale))));
      return;
    case "vignette": {
      const { fullWidth: w, fullHeight: h } = at;
      const round = Math.max(w, h);
      const rx = (w + (round - w) * f.roundness) / 2;
      const ry = (h + (round - h) * f.roundness) / 2;
      const start = 0.3 + f.size * 0.9;
      const end = start + 0.05 + f.softness * 0.9;
      all((i, p) => {
        const dx = (at.x + (p % width) + 0.5 - w / 2) / rx;
        const dy = (at.y + ((p / width) | 0) + 0.5 - h / 2) / ry;
        const t = clamp((Math.sqrt(dx * dx + dy * dy) - start) / (end - start));
        const k = t * t * (3 - 2 * t) * f.amount;
        for (let c = i; c < i + 3; c++) {
          const v = px[c] as number;
          px[c] = k < 0 ? v * (1 + k) : v + (1 - v) * k;
        }
      });
      return;
    }
    case "clarity": {
      const soft = blurred(px, at, clarityRadius(at.fullWidth, at.fullHeight));
      all((i) => {
        const l = luma(px[i] as number, px[i + 1] as number, px[i + 2] as number);
        const s = luma(soft[i] as number, soft[i + 1] as number, soft[i + 2] as number);
        const d = (l - s) * f.amount * (1 - (2 * l - 1) ** 2) * 1.5;
        for (let c = i; c < i + 3; c++) px[c] = clamp((px[c] as number) + d);
      });
      return;
    }
  }
}
