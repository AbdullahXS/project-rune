/**
 * Noise: how much a file has, measured from the file itself, and taking it away.
 *
 * Light arrives in grains, so noise grows with brightness: variance = `shot` · light + `read`. After
 * a square root it is even everywhere. The picture is then split into fine to coarse detail, and
 * each detail is kept as far as the detail around it stands out from the noise expected there (a
 * Wiener filter with local variance, Mihçak and others 1999). Colour is cleaned more strongly and
 * more coarsely than lightness, as eyes forgive it. bench/noise.ts has the comparison.
 */
import type { RawPhoto } from "../photo.ts";
import type { Planes } from "./demosaic.ts";

export interface Noise {
  shot: number;
  read: number;
}

/** In units where 1 is a full sensor. */
export function measureNoise(photo: RawPhoto, full: number): Noise {
  const { samples, width, active, planes, black, mosaic } = photo;
  const step = planes === 3 ? 1 : (mosaic?.width ?? 2);
  const range = full - black.values[0]!;
  const BINS = 20;
  const bins: number[][] = Array.from({ length: BINS }, () => []);
  const means: number[][] = Array.from({ length: BINS }, () => []);
  const side = 8;
  const span = side * step;
  // Blocks spread over the whole picture, about sixty thousand.
  const across = Math.floor(active.width / span);
  const down = Math.floor(active.height / span);
  const every = Math.max(1, Math.floor((across * down) / 60000));
  for (let n = 0; n < across * down; n += every) {
    const x0 = active.x + (n % across) * span;
    const y0 = active.y + Math.floor(n / across) * span;
    if (x0 + span >= width || y0 + span >= photo.height) continue;
    const dark = black.values[(y0 % black.height) * black.width + (x0 % black.width)]!;
    let sum = 0;
    let square = 0;
    let top = 0;
    for (let j = 0; j < side - 1; j++) {
      for (let i = 0; i < side - 1; i++) {
        const at = ((y0 + j * step) * width + x0 + i * step) * planes;
        const right = step * planes;
        const below = step * width * planes;
        const a = samples[at]!;
        const d = a - samples[at + right]! - samples[at + below]! + samples[at + below + right]!;
        sum += a;
        square += d * d;
        if (a > top) top = a;
      }
    }
    if (top >= full * 0.95) continue;
    const count = (side - 1) ** 2;
    const mean = (sum / count - dark) / range;
    if (mean < -0.01) continue;
    const bin = Math.max(
      0,
      Math.min(BINS - 1, Math.floor((Math.log2(Math.max(mean, 1e-4)) + 11) * 1.8)),
    );
    bins[bin]!.push(square / count / 4 / range / range);
    means[bin]!.push(mean);
  }
  // The calmest blocks of each brightness show noise and nothing else.
  let [s, sx, sy, sxx, sxy] = [0, 0, 0, 0, 0];
  const points: [number, number][] = [];
  bins.forEach((list, k) => {
    if (list.length < 60) return;
    const order = list.map((_, i) => i).sort((a, b) => list[a]! - list[b]!);
    const pick = order.slice(
      Math.floor(list.length * 0.05),
      Math.max(8, Math.floor(list.length * 0.2)),
    );
    const variance = pick.reduce((a, i) => a + list[i]!, 0) / pick.length;
    const mean = pick.reduce((a, i) => a + means[k]![i]!, 0) / pick.length;
    // The calm end of the spread that chance alone makes among blocks of this size.
    points.push([mean, variance / 0.72]);
  });
  for (const [x, y] of points) {
    const w = 1 / (y * y + 1e-14);
    s += w;
    sx += w * x;
    sy += w * y;
    sxx += w * x * x;
    sxy += w * x * y;
  }
  const det = s * sxx - sx * sx;
  let shot = points.length > 1 && det > 0 ? (s * sxy - sx * sy) / det : 0;
  let read = s ? (sy - shot * sx) / s : 1e-6;
  if (!(shot > 0)) {
    shot = 1e-5;
    read = s ? sy / s : 1e-6;
  }
  return { shot: Math.min(0.1, Math.max(1e-6, shot)), read: Math.min(0.01, Math.max(1e-9, read)) };
}

/** Lightness is cleaned on four sizes of detail, colour on five. */
const LEVELS = 5;
/** How far a pixel's result reaches: 2 · (1 + 2 + 4 + 8 + 16), and the window of the finest. */
export const NOISE_MARGIN = 66;

const KERNEL = [1 / 16, 4 / 16, 6 / 16] as const;

/** Smooths with holes of `step`, first along rows, then columns. Edges repeat. */
function smooth(
  from: Float32Array,
  to: Float32Array,
  spare: Float32Array,
  w: number,
  h: number,
  step: number,
): void {
  const [k2, k1, k0] = KERNEL;
  const [near, far] = [step, 2 * step];
  for (let y = 0; y < h; y++) {
    const r = y * w;
    const edge = (x: number) => {
      const at = (v: number) => from[r + (v < 0 ? 0 : v >= w ? w - 1 : v)]!;
      spare[r + x] =
        k0 * at(x) + k1 * (at(x - near) + at(x + near)) + k2 * (at(x - far) + at(x + far));
    };
    for (let x = 0; x < Math.min(w, far); x++) edge(x);
    for (let i = r + far; i < r + w - far; i++) {
      spare[i] =
        k0 * from[i]! +
        k1 * (from[i - near]! + from[i + near]!) +
        k2 * (from[i - far]! + from[i + far]!);
    }
    for (let x = Math.max(far, w - far); x < w; x++) edge(x);
  }
  for (let y = 0; y < h; y++) {
    const row = (v: number) => (v < 0 ? 0 : v >= h ? h - 1 : v) * w;
    const [a, b, c, d, e] = [
      row(y - 2 * step),
      row(y - step),
      y * w,
      row(y + step),
      row(y + 2 * step),
    ] as [number, number, number, number, number];
    const r = y * w;
    for (let x = 0; x < w; x++) {
      to[r + x] =
        k0 * spare[c + x]! +
        k1 * (spare[b + x]! + spare[d + x]!) +
        k2 * (spare[a + x]! + spare[e + x]!);
    }
  }
}

/** Mean over a square of 2·`reach`+1, by running sums. */
export function boxMean(
  from: Float32Array,
  to: Float32Array,
  spare: Float32Array,
  w: number,
  h: number,
  reach: number,
): void {
  for (let y = 0; y < h; y++) {
    const r = y * w;
    let sum = 0;
    for (let x = -reach; x <= reach; x++) sum += from[r + (x < 0 ? 0 : x >= w ? w - 1 : x)]!;
    for (let x = 0; x < w; x++) {
      spare[r + x] = sum;
      const add = x + reach + 1;
      const drop = x - reach;
      sum += from[r + (add >= w ? w - 1 : add)]! - from[r + (drop < 0 ? 0 : drop)]!;
    }
  }
  const sums = new Float64Array(w);
  const row = (v: number) => (v < 0 ? 0 : v >= h ? h - 1 : v) * w;
  for (let y = -reach; y <= reach; y++) {
    const r = row(y);
    for (let x = 0; x < w; x++) sums[x] = sums[x]! + spare[r + x]!;
  }
  const scale = 1 / (2 * reach + 1) ** 2;
  for (let y = 0; y < h; y++) {
    const r = y * w;
    const add = row(y + reach + 1);
    const drop = row(y - reach);
    for (let x = 0; x < w; x++) {
      to[r + x] = sums[x]! * scale;
      sums[x] = sums[x]! + spare[add + x]! - spare[drop + x]!;
    }
  }
}

/** Expected size of noise at each level: lightness, and the two colour differences. */
type Sizes = [Float64Array, Float64Array, Float64Array];

export class Denoiser {
  private readonly root: number;
  private readonly lift: number;
  private readonly sizes: Sizes;
  private spare: Float32Array[] = [];

  /**
   * `through` takes a mosaic of noise the way the picture goes, so that what is expected at each
   * level is measured and not assumed, whatever the sensor's pattern and the size worked at.
   */
  constructor(
    noise: Noise,
    through: (level: number, noise: Noise) => { p: Planes; w: number; h: number },
  ) {
    this.root = 2 / Math.sqrt(noise.shot);
    this.lift = noise.read / noise.shot;
    const { p, w, h } = through(0.06, noise);
    this.sizes = this.measure(p, w, h);
  }

  private room(n: number): Float32Array[] {
    if ((this.spare[0]?.length ?? 0) < n)
      this.spare = Array.from({ length: 7 }, () => new Float32Array(n));
    return this.spare;
  }
  private open(p: Planes, n: number): void {
    const { root, lift } = this;
    for (let i = 0; i < n; i++) {
      const r = root * Math.sqrt(Math.max(0, p.r[i]! + lift));
      const g = root * Math.sqrt(Math.max(0, p.g[i]! + lift));
      const b = root * Math.sqrt(Math.max(0, p.b[i]! + lift));
      p.r[i] = (r + 2 * g + b) / 4;
      p.g[i] = r - g;
      p.b[i] = b - g;
    }
  }
  private close(p: Planes, n: number): void {
    const { root, lift } = this;
    const back = 1 / (root * root);
    for (let i = 0; i < n; i++) {
      const y = p.r[i]!;
      const u = p.g[i]!;
      const v = p.b[i]!;
      const g = y - (u + v) / 4;
      const r = g + u;
      const b = g + v;
      // The mean of a square root is a little low; the noise that was taken away is put back.
      p.r[i] = r > 0 ? r * r * back - lift : -lift;
      p.g[i] = g > 0 ? g * g * back - lift : -lift;
      p.b[i] = b > 0 ? b * b * back - lift : -lift;
    }
  }
  private measure(p: Planes, w: number, h: number): Sizes {
    const n = w * h;
    this.open(p, n);
    const spare = this.room(n);
    return [p.r, p.g, p.b].map((plane) => {
      const out = new Float64Array(LEVELS);
      let from = Float32Array.from(plane.subarray(0, n));
      for (let l = 0; l < LEVELS; l++) {
        const to = new Float32Array(n);
        smooth(from, to, spare[0]!, w, h, 1 << l);
        let sum = 0;
        let count = 0;
        const edge = 24;
        for (let y = edge; y < h - edge; y++) {
          for (let x = edge; x < w - edge; x++) {
            sum += (from[y * w + x]! - to[y * w + x]!) ** 2;
            count++;
          }
        }
        out[l] = Math.sqrt(sum / Math.max(1, count));
        from = to;
      }
      return out;
    }) as Sizes;
  }

  /** `light` and `colour` from 0 to 1. Works in place on tightly packed planes. */
  run(p: Planes, w: number, h: number, light: number, colour: number): void {
    if (light <= 0 && colour <= 0) return;
    const n = w * h;
    this.open(p, n);
    if (light > 0) this.clean([p.r], [this.sizes[0]], w, h, 4, light * 1.9, 2);
    if (colour > 0)
      this.clean([p.g, p.b], [this.sizes[1], this.sizes[2]], w, h, LEVELS, colour * 3.2, 3);
    this.close(p, n);
  }

  private clean(
    planes: Float32Array[],
    sizes: Float64Array[],
    w: number,
    h: number,
    levels: number,
    much: number,
    reach: number,
  ): void {
    const n = w * h;
    const [spare, energy, fine, from0, to0, from1, to1] = this.room(n) as [
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
    ];
    const from = [from0, from1];
    const to = [to0, to1];
    planes.forEach((p, k) => {
      from[k]!.set(p.subarray(0, n));
      p.fill(0, 0, n);
    });
    for (let l = 0; l < levels; l++) {
      energy.fill(0, 0, n);
      planes.forEach((_, k) => {
        const [a, b] = [from[k]!, to[k]!];
        smooth(a, b, spare, w, h, 1 << l);
        const scale = 1 / (sizes[k]![l]! ** 2 * planes.length + 1e-12);
        for (let i = 0; i < n; i++) {
          const d = a[i]! - b[i]!;
          energy[i] = energy[i]! + d * d * scale;
        }
      });
      boxMean(energy, fine, spare, w, h, reach);
      const limit = much * much;
      planes.forEach((p, k) => {
        const [a, b] = [from[k]!, to[k]!];
        for (let i = 0; i < n; i++) {
          const e = fine[i]!;
          if (e > limit) p[i] = p[i]! + (a[i]! - b[i]!) * (1 - limit / e);
        }
        [from[k], to[k]] = [b, a];
      });
    }
    planes.forEach((p, k) => {
      const rest = from[k]!;
      for (let i = 0; i < n; i++) p[i] = p[i]! + rest[i]!;
    });
  }
}
