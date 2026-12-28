/**
 * Takes back the blur of lens and sensor, on lightness and in linear light: it blurs its own result,
 * compares that with the picture and adds what is missing, three times (Van Cittert's method). Steps
 * smaller than noise explains are left out, and results stay near the brightest and darkest
 * neighbour, so that edges get no halo. bench/sharpen.ts compares it with an unsharp mask that was
 * given the best settings for each picture.
 */
import type { Planes } from "./demosaic.ts";

/** Pixels around a tile that the result needs. */
export const SHARP_MARGIN = 12;

/** Above 1 it finds fine detail sooner; from 2 on, the finest could begin to swing. */
const GAIN = 1.5;

export class Sharpener {
  private room: Float32Array[] = [];

  private spare(n: number): Float32Array[] {
    if ((this.room[0]?.length ?? 0) < n)
      this.room = Array.from({ length: 4 }, () => new Float32Array(n));
    return this.room;
  }

  /** `much` 0 to 1. `sigma2(light)`: variance of the noise that is left at a lightness. */
  run(
    p: Planes,
    w: number,
    h: number,
    much: number,
    sigma2: (light: number) => number,
    blur = 0.75,
    rounds = 3,
  ): void {
    if (much <= 0) return;
    const n = w * h;
    const [light, guess, low, line] = this.spare(n) as [
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
    ];
    for (let i = 0; i < n; i++) {
      light[i] = Math.max(1e-6, 0.25 * p.r[i]! + 0.5 * p.g[i]! + 0.25 * p.b[i]!);
    }
    guess.set(light.subarray(0, n));
    const k1 = Math.exp(-1 / (2 * blur * blur));
    const k2 = Math.exp(-4 / (2 * blur * blur));
    const sum = 1 + 2 * k1 + 2 * k2;
    const k: [number, number, number] = [1 / sum, k1 / sum, k2 / sum];
    for (let round = 0; round < rounds; round++) {
      soften(guess, low, line, w, h, k);
      for (let i = 0; i < n; i++) {
        const seen = light[i]!;
        const d = seen - low[i]!;
        const v = sigma2(seen);
        // A step the size of the noise counts for a fifth, one of three times that nearly whole.
        guess[i] = Math.max(1e-7, guess[i]! + (GAIN * d * d * d) / (d * d + 4 * v + 1e-14));
      }
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const own = light[i]!;
        let lo = own;
        let hi = own;
        for (let j = i - w; j <= i + w; j += w) {
          for (let q = j - 1; q <= j + 1; q++) {
            const v = light[q]!;
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        }
        const over = 0.35 * (hi - lo);
        const v = Math.min(hi + over, Math.max(lo - over, guess[i]!));
        const f = Math.min(4, Math.max(0.25, 1 + much * (v / own - 1)));
        p.r[i] = p.r[i]! * f;
        p.g[i] = p.g[i]! * f;
        p.b[i] = p.b[i]! * f;
      }
    }
  }
}

function soften(
  from: Float32Array,
  to: Float32Array,
  line: Float32Array,
  w: number,
  h: number,
  [k0, k1, k2]: [number, number, number],
): void {
  const n = w * h;
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 2, i = r + 2; x < w - 2; x++, i++) {
      line[i] =
        k0 * from[i]! + k1 * (from[i - 1]! + from[i + 1]!) + k2 * (from[i - 2]! + from[i + 2]!);
    }
    for (const x of [0, 1, w - 2, w - 1]) line[r + x] = from[r + x]!;
  }
  for (let i = 2 * w; i < n - 2 * w; i++) {
    to[i] =
      k0 * line[i]! +
      k1 * (line[i - w]! + line[i + w]!) +
      k2 * (line[i - 2 * w]! + line[i + 2 * w]!);
  }
  for (let i = 0; i < 2 * w; i++) {
    to[i] = line[i]!;
    to[n - 1 - i] = line[n - 1 - i]!;
  }
}
