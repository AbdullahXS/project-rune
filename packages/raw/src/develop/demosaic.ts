/**
 * Three colours for each pixel of a sensor with a two by two pattern.
 *
 * Green is estimated along the calmer of the two directions, judged by a high-pass filter over
 * seven pixels, and as a ratio to a blurred copy of the raw picture instead of a plain mean, which
 * keeps edges free of false colour. Red and blue follow as differences to green, again along the
 * calmer direction. This is the method Luis Sanz Rodríguez published as "Ratio Corrected
 * Demosaicing". bench/demosaic.ts compares it with others on real photographs.
 */

/** Pixels around a tile that the result needs but that are not right themselves. */
export const MARGIN = 10;

export interface Planes {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
}
export const planes = (n: number): Planes => ({
  r: new Float32Array(n),
  g: new Float32Array(n),
  b: new Float32Array(n),
});

const EPS = 1e-5;
const SMALL = 1e-10;

export class Demosaic {
  private way = new Float32Array(0);
  private low = new Float32Array(0);
  private slant = new Float32Array(0);

  /** `cfa` is balanced, 0 to about 1. `colours` holds the four of the pattern at the tile's corner. */
  run(cfa: Float32Array, w: number, h: number, colours: ArrayLike<number>, out: Planes): void {
    const n = w * h;
    if (this.way.length < n) {
      this.way = new Float32Array(n);
      this.low = new Float32Array(n);
      this.slant = new Float32Array(n);
    }
    const { way, low, slant } = this;
    const { r, g, b } = out;
    const w2 = 2 * w;
    const w3 = 3 * w;
    const w4 = 4 * w;
    const is = (y: number, x: number) => colours[(y & 1) * 2 + (x & 1)]!;

    for (let y = 0, i = 0; y < h; y++) {
      const c0 = is(y, 0);
      const c1 = is(y, 1);
      for (let x = 0; x < w; x++, i++) {
        const c = x & 1 ? c1 : c0;
        const v = cfa[i]!;
        r[i] = c === 0 ? v : 0;
        g[i] = c === 1 ? v : 0;
        b[i] = c === 2 ? v : 0;
      }
    }

    // How much changes upwards against sideways: 0 calm upwards, 1 calm sideways.
    const upSquares = (i: number) => {
      const d =
        cfa[i - w3]! -
        cfa[i - w]! -
        cfa[i + w]! +
        cfa[i + w3]! -
        3 * (cfa[i - w2]! + cfa[i + w2]!) +
        6 * cfa[i]!;
      return d * d;
    };
    const sum = new Float32Array(w * 3);
    for (let y = 3; y < 6 && y < h - 3; y++) {
      for (let x = 0; x < w; x++) sum[(y % 3) * w + x] = upSquares(y * w + x);
    }
    for (let y = 4; y < h - 4; y++) {
      const row = y * w;
      if (y > 4) for (let x = 0; x < w; x++) sum[((y + 1) % 3) * w + x] = upSquares(row + w + x);
      const square = (i: number) => {
        const d =
          cfa[i - 3]! -
          cfa[i - 1]! -
          cfa[i + 1]! +
          cfa[i + 3]! -
          3 * (cfa[i - 2]! + cfa[i + 2]!) +
          6 * cfa[i]!;
        return d * d;
      };
      let h0 = square(row + 3);
      let h1 = square(row + 4);
      for (let x = 4; x < w - 4; x++) {
        const i = row + x;
        const h2 = square(i + 1);
        const up = Math.max(SMALL, sum[x]! + sum[w + x]! + sum[w2 + x]!);
        const side = Math.max(SMALL, h0 + h1 + h2);
        way[i] = up / (up + side);
        h0 = h1;
        h1 = h2;
      }
    }

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1 + (is(y, 1) === 1 ? 1 : 0), i = y * w + x; x < w - 1; x += 2, i += 2) {
        low[i] =
          0.25 * cfa[i]! +
          0.125 * (cfa[i - w]! + cfa[i + w]! + cfa[i - 1]! + cfa[i + 1]!) +
          0.0625 * (cfa[i - w - 1]! + cfa[i - w + 1]! + cfa[i + w - 1]! + cfa[i + w + 1]!);
      }
    }
    /** The clearer of a pixel's own direction and that around it. */
    const clearer = (map: Float32Array, i: number) => {
      const own = map[i]!;
      const near = 0.25 * (map[i - w - 1]! + map[i - w + 1]! + map[i + w - 1]! + map[i + w + 1]!);
      return Math.abs(0.5 - own) < Math.abs(0.5 - near) ? near : own;
    };

    // Green where red and blue are.
    for (let y = 5; y < h - 5; y++) {
      for (let x = 5 + (is(y, 5) === 1 ? 1 : 0), i = y * w + x; x < w - 5; x += 2, i += 2) {
        const c = cfa[i]!;
        const n1 = cfa[i - w]!;
        const s1 = cfa[i + w]!;
        const w1 = cfa[i - 1]!;
        const e1 = cfa[i + 1]!;
        const ns = Math.abs(n1 - s1);
        const we = Math.abs(w1 - e1);
        const up =
          EPS +
          ns +
          Math.abs(c - cfa[i - w2]!) +
          Math.abs(n1 - cfa[i - w3]!) +
          Math.abs(cfa[i - w2]! - cfa[i - w4]!);
        const down =
          EPS +
          ns +
          Math.abs(c - cfa[i + w2]!) +
          Math.abs(s1 - cfa[i + w3]!) +
          Math.abs(cfa[i + w2]! - cfa[i + w4]!);
        const left =
          EPS +
          we +
          Math.abs(c - cfa[i - 2]!) +
          Math.abs(w1 - cfa[i - 3]!) +
          Math.abs(cfa[i - 2]! - cfa[i - 4]!);
        const right =
          EPS +
          we +
          Math.abs(c - cfa[i + 2]!) +
          Math.abs(e1 - cfa[i + 3]!) +
          Math.abs(cfa[i + 2]! - cfa[i + 4]!);
        const l = low[i]!;
        const est = (near: number, far: number) => near * (1 + (l - far) / (EPS + l + far));
        const vertical = (down * est(n1, low[i - w2]!) + up * est(s1, low[i + w2]!)) / (up + down);
        const sideways =
          (right * est(w1, low[i - 2]!) + left * est(e1, low[i + 2]!)) / (left + right);
        const d = clearer(way, i);
        g[i] = Math.max(0, d * sideways + (1 - d) * vertical);
      }
    }

    // Red where blue is and the other way round, along the calmer diagonal.
    for (let y = 4; y < h - 4; y++) {
      for (let x = 4 + (is(y, 4) === 1 ? 1 : 0), i = y * w + x; x < w - 4; x += 2, i += 2) {
        const p =
          cfa[i - w3 - 3]! -
          cfa[i - w - 1]! -
          cfa[i + w + 1]! +
          cfa[i + w3 + 3]! -
          3 * (cfa[i - w2 - 2]! + cfa[i + w2 + 2]!) +
          6 * cfa[i]!;
        const q =
          cfa[i - w3 + 3]! -
          cfa[i - w + 1]! -
          cfa[i + w - 1]! +
          cfa[i + w3 - 3]! -
          3 * (cfa[i - w2 + 2]! + cfa[i + w2 - 2]!) +
          6 * cfa[i]!;
        slant[i] = (p * p + SMALL) / (p * p + q * q + 2 * SMALL);
      }
    }
    for (let y = 7; y < h - 7; y++) {
      const first = is(y, 7) === 1 ? 8 : 7;
      const plane = is(y, first) === 0 ? b : r;
      for (let x = first, i = y * w + x; x < w - 7; x += 2, i += 2) {
        const here = g[i]!;
        const nw = plane[i - w - 1]!;
        const ne = plane[i - w + 1]!;
        const sw = plane[i + w - 1]!;
        const se = plane[i + w + 1]!;
        const gnw =
          EPS +
          Math.abs(nw - se) +
          Math.abs(nw - plane[i - w3 - 3]!) +
          Math.abs(here - g[i - w2 - 2]!);
        const gne =
          EPS +
          Math.abs(ne - sw) +
          Math.abs(ne - plane[i - w3 + 3]!) +
          Math.abs(here - g[i - w2 + 2]!);
        const gsw =
          EPS +
          Math.abs(ne - sw) +
          Math.abs(sw - plane[i + w3 - 3]!) +
          Math.abs(here - g[i + w2 - 2]!);
        const gse =
          EPS +
          Math.abs(nw - se) +
          Math.abs(se - plane[i + w3 + 3]!) +
          Math.abs(here - g[i + w2 + 2]!);
        const p = (gnw * (se - g[i + w + 1]!) + gse * (nw - g[i - w - 1]!)) / (gnw + gse);
        const q = (gne * (sw - g[i + w - 1]!) + gsw * (ne - g[i - w + 1]!)) / (gne + gsw);
        // The neighbours that hold a direction lie two away on the diagonals.
        const own = slant[i]!;
        const near = 0.25 * (slant[i - w2]! + slant[i + w2]! + slant[i - 2]! + slant[i + 2]!);
        const d = Math.abs(0.5 - own) < Math.abs(0.5 - near) ? near : own;
        plane[i] = Math.max(0, here + (1 - d) * p + d * q);
      }
    }

    // Red and blue where green is.
    for (let y = 8; y < h - 8; y++) {
      for (let x = is(y, 8) === 1 ? 8 : 9, i = y * w + x; x < w - 8; x += 2, i += 2) {
        const d = clearer(way, i);
        const here = g[i]!;
        const n0 = EPS + Math.abs(here - g[i - w2]!);
        const s0 = EPS + Math.abs(here - g[i + w2]!);
        const w0 = EPS + Math.abs(here - g[i - 2]!);
        const e0 = EPS + Math.abs(here - g[i + 2]!);
        for (let k = 0; k < 2; k++) {
          const plane = k ? b : r;
          const up = plane[i - w]!;
          const down = plane[i + w]!;
          const left = plane[i - 1]!;
          const right = plane[i + 1]!;
          const sn = Math.abs(up - down);
          const ew = Math.abs(left - right);
          const gn = n0 + sn + Math.abs(up - plane[i - w3]!);
          const gs = s0 + sn + Math.abs(down - plane[i + w3]!);
          const gw = w0 + ew + Math.abs(left - plane[i - 3]!);
          const ge = e0 + ew + Math.abs(right - plane[i + 3]!);
          const v = (gn * (down - g[i + w]!) + gs * (up - g[i - w]!)) / (gn + gs);
          const s = (ge * (left - g[i - 1]!) + gw * (right - g[i + 1]!)) / (gw + ge);
          plane[i] = Math.max(0, here + (1 - d) * v + d * s);
        }
      }
    }
  }
}
