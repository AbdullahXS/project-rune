/** From the light of the scene to the brightness of the picture. */
import type { Settings } from "../settings.ts";
import { boxMean } from "./noise.ts";

/** Display brightness (0 to 1, as light) to the number stored, and back: the curve of sRGB and P3. */
export const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
export const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** Points of a curve that rises everywhere, x and y both rising. */
export type Curve = [number, number][];

/** A smooth curve through points that never swings beyond them (Fritsch and Carlson 1980). */
export function through(points: Curve): (x: number) => number {
  const n = points.length;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const d = xs.slice(1).map((x, i) => (ys[i + 1]! - ys[i]!) / (x - xs[i]!));
  const m = xs.map((_, i) => {
    if (i === 0) return d[0]!;
    if (i === n - 1) return d[n - 2]!;
    return d[i - 1]! * d[i]! <= 0 ? 0 : (2 * d[i - 1]! * d[i]!) / (d[i - 1]! + d[i]!);
  });
  return (x) => {
    if (x <= xs[0]!) return ys[0]!;
    if (x >= xs[n - 1]!) return ys[n - 1]!;
    let i = 0;
    while (x > xs[i + 1]!) i++;
    const w = xs[i + 1]! - xs[i]!;
    const t = (x - xs[i]!) / w;
    const a = 1 - t;
    return (
      ys[i]! * a * a * (1 + 2 * t) +
      m[i]! * w * a * a * t +
      ys[i + 1]! * t * t * (3 - 2 * t) -
      m[i + 1]! * w * t * t * a
    );
  };
}

/**
 * Brightness as cameras give it when a file has no picture of its own to follow: stops below a full
 * sensor against stored brightness.
 */
export const USUAL: Curve = [
  [-14, 0],
  [-10, 0.012],
  [-8, 0.05],
  [-6.5, 0.13],
  [-5, 0.27],
  [-4, 0.39],
  [-3, 0.53],
  [-2, 0.69],
  [-1, 0.85],
  [-0.4, 0.94],
  [0, 1],
];

/**
 * The curve that gives the sensor's light the brightness of the camera's own JPEG: both are sorted,
 * and equal ranks belong together. `light` is linear, `shown` 0 to 1 as stored. Null when the two
 * cannot be the same picture or there is too little in them.
 */
export function followJpeg(light: Float32Array, shown: Float32Array): Curve | null {
  if (light.length < 1000 || shown.length < 1000) return null;
  const a = Float32Array.from(light).sort();
  const b = Float32Array.from(shown).sort();
  const at = (s: Float32Array, q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
  const points: Curve = [];
  for (let stop = -12; stop <= 0.01; stop += 0.5) {
    const v = 2 ** stop;
    // Rank of this light.
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (a[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    const q = lo / a.length;
    // Too few pixels at an end say little.
    if (q < 0.003 || q > 0.997) continue;
    points.push([stop, at(b, q)]);
  }
  if (points.length < 4) return null;
  const usual = through(USUAL);
  // Compared with the usual curve the difference is an exposure and a little shape: smooth it.
  const shift = points.map(([x, y]) => {
    let lo = -14;
    let hi = 0;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (usual(mid) < y) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2 - x;
  });
  const smooth = shift.map((_, i) => {
    const near = shift.slice(Math.max(0, i - 2), i + 3);
    return near.reduce((s, v) => s + v, 0) / near.length;
  });
  const middle = [...smooth].sort((x, y) => x - y)[smooth.length >> 1]!;
  if (Math.abs(middle) > 4) return null;
  const first = points[0]![0];
  const last = points[points.length - 1]![0];
  const out: Curve = [];
  for (let stop = -14; stop <= 3; stop += 0.5) {
    let s: number;
    if (stop <= first) s = smooth[0]!;
    else if (stop >= last) s = smooth[smooth.length - 1]!;
    else {
      const i = Math.min(points.length - 2, points.findIndex((p) => p[0] >= stop) - 1);
      const k = Math.max(0, i);
      const f = (stop - points[k]![0]) / (points[k + 1]![0] - points[k]![0]);
      s = smooth[k]! * (1 - f) + smooth[k + 1]! * f;
    }
    const y = usual(stop + s);
    const before = out[out.length - 1];
    out.push([stop, before ? Math.max(before[1] + 1e-4, y) : y]);
    if (y >= 1) break;
  }
  const top = out[out.length - 1]!;
  if (top[1] < 1) out.push([top[0] + 0.5, 1]);
  else top[1] = 1;
  return out;
}

const SIZE = 4096;
/** Light up to eight times a full sensor has a place in the table; dark light gets more of it. */
const TOP = 8;

/** Light in, brightness out (also as light), as a table. */
export class Tone {
  private readonly table = new Float32Array(SIZE + 2);
  /** Stops at which the picture is nearly white. */
  readonly white: number;

  constructor(s: Settings, base: Curve | null) {
    const flat = s.look === "flat";
    const look = through(base ?? USUAL);
    const shown = (light: number) =>
      flat ? encode(Math.min(1, light)) : look(Math.log2(Math.max(light, 1e-6)));
    let lo = -10;
    let hi = 3;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (shown(2 ** mid) < 0.95) lo = mid;
      else hi = mid;
    }
    this.white = (lo + hi) / 2;
    const gain = 2 ** s.exposure;
    // Whites and blacks move the ends of the range, contrast bends around the middle.
    const top = 1 - s.whites * 0.0025;
    const bottom = s.blacks * -0.0012;
    const bend = 2 ** (s.contrast / 100);
    const middle = 0.46;
    const own = s.curve && s.curve.length > 1 ? through(s.curve) : null;
    for (let i = 0; i <= SIZE + 1; i++) {
      const light = (i / SIZE) ** 4 * TOP * gain;
      let v = shown(light);
      if (bottom > 0) v = Math.max(0, v - bottom * (1 - v) ** 3);
      else if (bottom < 0) v -= bottom * (1 - v) ** 4 * Math.min(1, v * 40);
      v = Math.min(1, v / top);
      if (bend !== 1) {
        v =
          v < middle
            ? middle * (v / middle) ** bend
            : 1 - (1 - middle) * ((1 - v) / (1 - middle)) ** bend;
      }
      if (own) v = own(v);
      this.table[i] = decode(Math.min(1, Math.max(0, v)));
    }
  }
  at(light: number): number {
    if (light <= 0) return this.table[0]!;
    const p = Math.sqrt(Math.sqrt(light / TOP)) * SIZE;
    if (p >= SIZE) return this.table[SIZE]!;
    const i = Math.floor(p);
    return this.table[i]! + (this.table[i + 1]! - this.table[i]!) * (p - i);
  }
}

/**
 * How bright the surroundings of each place are, in stops, following edges: a guided filter (He, Sun
 * and Tang 2010) on a small copy. Highlights and shadows change by it, so that what lies inside them
 * keeps its contrast. The same map serves the preview and the full size.
 */
export class Surroundings {
  private readonly w: number;
  private readonly h: number;
  private readonly a: Float32Array;
  private readonly b: Float32Array;

  constructor(stops: Float32Array, w: number, h: number) {
    this.w = w;
    this.h = h;
    const n = w * h;
    const reach = Math.max(2, Math.round(Math.max(w, h) / 40));
    const spare = new Float32Array(n);
    const mean = new Float32Array(n);
    const a = new Float32Array(n);
    const b = new Float32Array(n);
    boxMean(stops, mean, spare, w, h, reach);
    for (let i = 0; i < n; i++) b[i] = stops[i]! * stops[i]!;
    boxMean(b, a, spare, w, h, reach);
    for (let i = 0; i < n; i++) {
      const variance = Math.max(0, a[i]! - mean[i]! * mean[i]!);
      a[i] = variance / (variance + 0.7);
      b[i] = mean[i]! * (1 - a[i]!);
    }
    this.a = new Float32Array(n);
    this.b = new Float32Array(n);
    boxMean(a, this.a, spare, w, h, reach);
    boxMean(b, this.b, spare, w, h, reach);
  }

  /** `u` and `v` from 0 to 1 across the picture; `stops`, the pixel's own brightness. */
  at(u: number, v: number, stops: number): number {
    const { w, h, a, b } = this;
    const x = Math.max(0, Math.min(w - 1.001, u * w - 0.5));
    const y = Math.max(0, Math.min(h - 1.001, v * h - 0.5));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const i = y0 * w + x0;
    const right = x0 + 1 < w ? 1 : 0;
    const down = y0 + 1 < h ? w : 0;
    const fx = x - x0;
    const fy = y - y0;
    const f00 = (1 - fx) * (1 - fy);
    const f10 = fx * (1 - fy);
    const f01 = (1 - fx) * fy;
    const f11 = fx * fy;
    const A = a[i]! * f00 + a[i + right]! * f10 + a[i + down]! * f01 + a[i + down + right]! * f11;
    const B = b[i]! * f00 + b[i + right]! * f10 + b[i + down]! * f01 + b[i + down + right]! * f11;
    return A * stops + B;
  }
}

const ease = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));

/** Stops to add where the surroundings lie `z` stops below white. Never turns bright and dark round. */
export function lift(z: number, highlights: number, shadows: number): number {
  let out = 0;
  if (shadows) out += (shadows / 100) * 2.2 * (1 - ease((z + 6) / 5));
  if (highlights) {
    out += (highlights / 100) * 1.2 * ease((z + 3) / 3);
    // Beyond white only darkening makes sense: it brings back what is there.
    if (z > 0 && highlights < 0) out += (highlights / 100) * 0.7 * z;
  }
  return out;
}
