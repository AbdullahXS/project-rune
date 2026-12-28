/**
 * Three colours for each pixel of Fujifilm's X-Trans sensors, by the method of Frank Markesteijn:
 * the picture is worked out along four directions, and each pixel takes the directions along which
 * its surroundings change most evenly. Written after `xtrans_interpolate` in dcraw 9.28 by Dave
 * Coffin ("free for all uses"), in floating point, with all four directions complete after the
 * first pass, and evenness judged in lightness and two colour differences.
 */
import type { Planes } from "./demosaic.ts";

export const XTRANS_MARGIN = 12;

const ORTH = [1, 0, 0, 1, -1, 0, 0, -1, 1, 0, 0, 1];
const PATT = [
  [0, 1, 0, -1, 2, 0, -1, 0, 1, 1, 1, -1, 0, 0, 0, 0],
  [0, 1, 0, -2, 1, 0, -2, 0, 1, 1, -2, -2, 1, -1, -1, 1],
];
const mod3 = (v: number) => ((v % 3) + 3) % 3;

export class XTrans {
  private size = 0;
  private dirs: Float32Array[][] = [];
  private slopes: Float32Array[] = [];
  private even: Uint8Array[] = [];
  private luma = new Float32Array(0);
  private cb = new Float32Array(0);
  private cr = new Float32Array(0);
  private readonly passes: 1 | 2 | 3;

  constructor(passes: 1 | 2 | 3 = 1) {
    this.passes = passes;
  }

  private room(n: number, count: number): void {
    if (this.size >= n) return;
    this.size = n;
    this.dirs = Array.from({ length: count }, () => [0, 1, 2].map(() => new Float32Array(n)));
    this.slopes = Array.from({ length: count }, () => new Float32Array(n));
    this.even = Array.from({ length: count }, () => new Uint8Array(n));
    this.luma = new Float32Array(n);
    this.cb = new Float32Array(n);
    this.cr = new Float32Array(n);
  }

  /** `colours` are the 36 of the pattern at the tile's corner. */
  run(cfa: Float32Array, w: number, h: number, colours: ArrayLike<number>, out: Planes): void {
    const n = w * h;
    const count = this.passes > 1 ? 8 : 4;
    this.room(n, count);
    const { dirs } = this;
    const fcol = (y: number, x: number) => colours[(((y % 6) + 6) % 6) * 6 + (((x % 6) + 6) % 6)]!;

    // Around each pixel that is not green lies a hexagon of green, and the other way round.
    const hexes: Int32Array[] = Array.from({ length: 9 }, () => new Int32Array(8));
    let sy = 0;
    let sx = 0;
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) {
        const green = fcol(y, x) === 1 ? 1 : 0;
        let run = 0;
        for (let d = 0; d < 10; d += 2) {
          if (fcol(y + ORTH[d]!, x + ORTH[d + 2]!) === 1) run = 0;
          else run++;
          if (run === 4) {
            sy = y;
            sx = x;
          }
          if (run !== green + 1) continue;
          const p = PATT[green]!;
          for (let c = 0; c < 8; c++) {
            const v = ORTH[d]! * p[c * 2]! + ORTH[d + 1]! * p[c * 2 + 1]!;
            const e = ORTH[d + 2]! * p[c * 2]! + ORTH[d + 3]! * p[c * 2 + 1]!;
            hexes[y * 3 + x]![c ^ ((green * 2) & d)] = e + v * w;
          }
        }
      }
    }
    const hexAt = (y: number, x: number) => hexes[(y % 3) * 3 + (x % 3)]!;

    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const c = fcol(y, x);
        for (let k = 0; k < 3; k++) dirs[0]![k]![i] = k === c ? cfa[i]! : 0;
      }
    }
    for (let d = 1; d < 4; d++)
      for (let k = 0; k < 3; k++) dirs[d]![k]!.set(dirs[0]![k]!.subarray(0, n));

    // Green in four directions, never beyond the greens around.
    const least = this.cb;
    const most = this.cr;
    for (let y = 3; y < h - 3; y++) {
      const flip = mod3(y - sy) === 0 ? 1 : 0;
      for (let x = 3; x < w - 3; x++) {
        if (fcol(y, x) === 1) continue;
        const i = y * w + x;
        const q = hexAt(y, x);
        let lo = Infinity;
        let hi = -Infinity;
        for (let c = 0; c < 6; c++) {
          const v = cfa[i + q[c]!]!;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        least[i] = lo;
        most[i] = hi;
        const own = cfa[i]!;
        const [h0, h1, h2, h3] = q as unknown as [number, number, number, number];
        const guess = [
          174 * (cfa[i + h1]! + cfa[i + h0]!) - 46 * (cfa[i + 2 * h1]! + cfa[i + 2 * h0]!),
          223 * cfa[i + h3]! + 33 * cfa[i + h2]! + 92 * (own - cfa[i - h2]!),
          0,
          0,
        ];
        for (let c = 0; c < 2; c++) {
          const s = q[4 + c]!;
          const far = i + 3 * s < n && i - 3 * s >= 0 && i + 3 * s >= 0 && i - 3 * s < n;
          guess[2 + c] =
            164 * cfa[i + s]! +
            92 * cfa[i - 2 * s]! +
            (far ? 33 * (2 * own - cfa[i + 3 * s]! - cfa[i - 3 * s]!) : 0);
        }
        for (let c = 0; c < 4; c++) {
          const v = guess[c]! / 256;
          dirs[c ^ flip]![1]![i] = v < lo ? lo : v > hi ? hi : v;
        }
      }
    }

    const startY = sy + 3;
    const startX = sx + 3;
    for (let pass = 0; pass < this.passes; pass++) {
      const base = pass ? 4 : 0;
      if (pass === 1) {
        for (let d = 0; d < 4; d++)
          for (let k = 0; k < 3; k++) dirs[4 + d]![k]!.set(dirs[d]![k]!.subarray(0, n));
      }
      if (pass) {
        // Green again, now that nearer pixels have all colours.
        for (let y = 5; y < h - 5; y++) {
          const flip = mod3(y - sy) === 0 ? 1 : 0;
          for (let x = 5; x < w - 5; x++) {
            const f = fcol(y, x);
            if (f === 1) continue;
            const i = y * w + x;
            const q = hexAt(y, x);
            for (let d = 3; d < 6; d++) {
              const p = dirs[base + ((d - 2) ^ flip)]!;
              const g = p[1]!;
              const own = p[f]!;
              const s = q[d]!;
              const v =
                (g[i - 2 * s]! + 2 * g[i + s]! - own[i - 2 * s]! - 2 * own[i + s]! + 3 * own[i]!) /
                3;
              g[i] = v < least[i]! ? least[i]! : v > most[i]! ? most[i]! : v;
            }
          }
        }
      }

      // Red and blue where a green stands alone.
      const guess = [new Float64Array(6), new Float64Array(6), new Float64Array(6)];
      const rough = new Float64Array(6);
      for (let y = startY; y < h - 5; y += 3) {
        for (let x = startX; x < w - 5; x += 3) {
          const at = y * w + x;
          let c = fcol(y, x + 1);
          let step = 1;
          rough.fill(0);
          for (let d = 0, dir = base; d < 6; d++) {
            const p = dirs[dir]!;
            const g = p[1]!;
            for (let k = 0; k < 2; k++) {
              const s = step << k;
              const bend = 2 * g[at]! - g[at + s]! - g[at - s]!;
              guess[c]![d] = bend + p[c]![at + s]! + p[c]![at - s]!;
              if (d > 1) {
                const slope = g[at + s]! - g[at - s]! - p[c]![at + s]! + p[c]![at - s]!;
                rough[d] = rough[d]! + slope * slope + bend * bend;
              }
              c ^= 2;
            }
            if (d > 1 && d & 1 && rough[d - 1]! < rough[d]!) {
              guess[0]![d] = guess[0]![d - 1]!;
              guess[2]![d] = guess[2]![d - 1]!;
            }
            if (d < 2 || d & 1) {
              p[0]![at] = Math.max(0, guess[0]![d]! / 2);
              p[2]![at] = Math.max(0, guess[2]![d]! / 2);
              dir++;
            }
            step = step === 1 ? w : 1;
            c ^= 2;
          }
        }
      }

      // Red for blue pixels and the other way round.
      for (let y = 5; y < h - 5; y++) {
        const down = mod3(y - sy) !== 0;
        const c = down ? w : 1;
        const across = 3 * (down ? 1 : w);
        for (let x = 5; x < w - 5; x++) {
          const f = 2 - fcol(y, x);
          if (f === 1) continue;
          const i = y * w + x;
          for (let d = 0; d < 4; d++) {
            const p = dirs[base + d]!;
            const g = p[1]!;
            let s = c;
            if (d < 2 && (d === 1) !== down) {
              const near = Math.abs(g[i]! - g[i + c]!) + Math.abs(g[i]! - g[i - c]!);
              const far = Math.abs(g[i]! - g[i + across]!) + Math.abs(g[i]! - g[i - across]!);
              if (near >= 2 * far) s = across;
            }
            const v = (p[f]![i + s]! + p[f]![i - s]! + 2 * g[i]! - g[i + s]! - g[i - s]!) / 2;
            p[f]![i] = v > 0 ? v : 0;
          }
        }
      }

      // Red and blue in the squares of four greens.
      for (let y = 6; y < h - 6; y++) {
        if (mod3(y - sy) === 0) continue;
        for (let x = 6; x < w - 6; x++) {
          if (mod3(x - sx) === 0) continue;
          const i = y * w + x;
          const q = hexAt(y, x);
          for (let d = 0; d < 4; d++) {
            const p = dirs[base + d]!;
            const g = p[1]!;
            const a = q[d * 2]!;
            const b = q[d * 2 + 1]!;
            const uneven = a + b !== 0;
            for (let c = 0; c < 3; c += 2) {
              const o = p[c]!;
              const v = uneven
                ? (3 * g[i]! - 2 * g[i + a]! - g[i + b]! + 2 * o[i + a]! + o[i + b]!) / 3
                : (2 * g[i]! - g[i + a]! - g[i + b]! + o[i + a]! + o[i + b]!) / 2;
              o[i] = v > 0 ? v : 0;
            }
          }
        }
      }
    }

    // How evenly each direction's picture changes along it. Square roots: as the eye sees it.
    const { luma, cb, cr } = this;
    const ways = [1, w, w + 1, w - 1];
    for (let d = 0; d < count; d++) {
      const [r, g, b] = dirs[d] as [Float32Array, Float32Array, Float32Array];
      for (let i = 0; i < n; i++) {
        const R = Math.sqrt(r[i]!);
        const G = Math.sqrt(g[i]! > 0 ? g[i]! : 0);
        const B = Math.sqrt(b[i]!);
        const y = 0.2627 * R + 0.678 * G + 0.0593 * B;
        luma[i] = y;
        cb[i] = (B - y) * 0.56433;
        cr[i] = (R - y) * 0.67815;
      }
      const s = ways[d & 3]!;
      const slope = this.slopes[d]!;
      for (let y = 6; y < h - 6; y++) {
        for (let x = 6, i = y * w + 6; x < w - 6; x++, i++) {
          const a = 2 * luma[i]! - luma[i + s]! - luma[i - s]!;
          const e = 2 * cb[i]! - cb[i + s]! - cb[i - s]!;
          const f = 2 * cr[i]! - cr[i + s]! - cr[i - s]!;
          slope[i] = a * a + e * e + f * f;
        }
      }
    }
    for (let d = 0; d < count; d++) this.even[d]!.fill(0, 0, n);
    for (let y = 7; y < h - 7; y++) {
      for (let x = 7, i = y * w + 7; x < w - 7; x++, i++) {
        let limit = Infinity;
        for (let d = 0; d < count; d++) limit = Math.min(limit, this.slopes[d]![i]!);
        limit *= 8;
        for (let d = 0; d < count; d++) {
          const s = this.slopes[d]!;
          let c = 0;
          for (let j = i - w; j <= i + w; j += w) {
            if (s[j - 1]! <= limit) c++;
            if (s[j]! <= limit) c++;
            if (s[j + 1]! <= limit) c++;
          }
          this.even[d]![i] = c;
        }
      }
    }
    const score = new Int32Array(8);
    for (let y = 9; y < h - 9; y++) {
      for (let x = 9, i = y * w + 9; x < w - 9; x++, i++) {
        let best = 0;
        for (let d = 0; d < count; d++) {
          const e = this.even[d]!;
          let sum = 0;
          for (let j = i - 2 * w; j <= i + 2 * w; j += w)
            sum += e[j - 2]! + e[j - 1]! + e[j]! + e[j + 1]! + e[j + 2]!;
          score[d] = sum;
        }
        for (let d = 0; d < count - 4; d++) {
          if (score[d]! < score[d + 4]!) score[d] = 0;
          else if (score[d]! > score[d + 4]!) score[d + 4] = 0;
        }
        for (let d = 0; d < count; d++) best = Math.max(best, score[d]!);
        best -= best >> 3;
        let r = 0;
        let g = 0;
        let b = 0;
        let m = 0;
        for (let d = 0; d < count; d++) {
          if (score[d]! < best) continue;
          const p = dirs[d]!;
          r += p[0]![i]!;
          g += p[1]![i]!;
          b += p[2]![i]!;
          m++;
        }
        out.r[i] = r / m;
        out.g[i] = g / m;
        out.b[i] = b / m;
      }
    }
  }
}
