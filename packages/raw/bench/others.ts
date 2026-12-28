/** Known methods that bench/demosaic.ts compares with. Not used by the app. */
import type { Planes } from "../src/develop/demosaic.ts";

type Method = (cfa: Float32Array, w: number, h: number, c: ArrayLike<number>, out: Planes) => void;
const at = (c: ArrayLike<number>, y: number, x: number) => c[(y & 1) * 2 + (x & 1)]!;

export const bilinear: Method = (cfa, w, h, c, out) => {
  const p = [out.r, out.g, out.b];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const s = [0, 0, 0];
      const n = [0, 0, 0];
      const own = at(c, y, x);
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const k = at(c, y + j, x + i);
          const wt = (2 - Math.abs(i)) * (2 - Math.abs(j));
          s[k] = s[k]! + wt * cfa[(y + j) * w + x + i]!;
          n[k] = n[k]! + wt;
        }
      for (let k = 0; k < 3; k++) p[k]![y * w + x] = k === own ? cfa[y * w + x]! : s[k]! / n[k]!;
    }
};

/** Malvar, He and Cutler 2004: straight filters of five by five. */
export const malvar: Method = (cfa, w, h, c, out) => {
  const p = [out.r, out.g, out.b];
  const w2 = 2 * w;
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const own = at(c, y, x);
      const v = cfa[i]!;
      const near = cfa[i - 1]! + cfa[i + 1]! + cfa[i - w]! + cfa[i + w]!;
      const far = cfa[i - 2]! + cfa[i + 2]! + cfa[i - w2]! + cfa[i + w2]!;
      const diag = cfa[i - w - 1]! + cfa[i - w + 1]! + cfa[i + w - 1]! + cfa[i + w + 1]!;
      if (own !== 1) {
        p[own]![i] = v;
        out.g[i] = (4 * v - far + 2 * near) / 8;
        p[2 - own]![i] = (6 * v - 1.5 * far + 2 * diag) / 8;
      } else {
        out.g[i] = v;
        const row = at(c, y, x + 1);
        const side = cfa[i - 1]! + cfa[i + 1]!;
        const up = cfa[i - w]! + cfa[i + w]!;
        const s2 = cfa[i - 2]! + cfa[i + 2]!;
        const u2 = cfa[i - w2]! + cfa[i + w2]!;
        p[row]![i] = (5 * v + 4 * side - s2 + 0.5 * u2 - diag) / 8;
        p[2 - row]![i] = (5 * v + 4 * up - u2 + 0.5 * s2 - diag) / 8;
      }
    }
};

const fillFromGreen = (
  cfa: Float32Array,
  w: number,
  h: number,
  c: ArrayLike<number>,
  out: Planes,
) => {
  const { g } = out;
  const p = [out.r, g, out.b];
  for (let y = 3; y < h - 3; y++)
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      const own = at(c, y, x);
      if (own !== 1) {
        p[own]![i] = cfa[i]!;
        let s = 0;
        for (const k of [-w - 1, -w + 1, w - 1, w + 1]) s += cfa[i + k]! - g[i + k]!;
        p[2 - own]![i] = g[i]! + s / 4;
      } else {
        const row = at(c, y, x + 1);
        p[row]![i] = g[i]! + (cfa[i - 1]! - g[i - 1]! + cfa[i + 1]! - g[i + 1]!) / 2;
        p[2 - row]![i] = g[i]! + (cfa[i - w]! - g[i - w]! + cfa[i + w]! - g[i + w]!) / 2;
      }
    }
};

/** Hamilton and Adams 1997: green along the calmer direction, with a correction from the own colour. */
export const hamilton: Method = (cfa, w, h, c, out) => {
  const { g } = out;
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (at(c, y, x) === 1) {
        g[i] = cfa[i]!;
        continue;
      }
      const dh = 2 * cfa[i]! - cfa[i - 2]! - cfa[i + 2]!;
      const dv = 2 * cfa[i]! - cfa[i - 2 * w]! - cfa[i + 2 * w]!;
      const gh = Math.abs(cfa[i - 1]! - cfa[i + 1]!) + Math.abs(dh);
      const gv = Math.abs(cfa[i - w]! - cfa[i + w]!) + Math.abs(dv);
      const eh = (cfa[i - 1]! + cfa[i + 1]!) / 2 + dh / 4;
      const ev = (cfa[i - w]! + cfa[i + w]!) / 2 + dv / 4;
      g[i] = gh < gv ? eh : gv < gh ? ev : (eh + ev) / 2;
    }
  fillFromGreen(cfa, w, h, c, out);
};

/** Zhang and Wu 2005: colour differences in both directions, joined by least squares. */
export const zhangWu: Method = (cfa, w, h, c, out) => {
  const n = w * h;
  const dh = new Float32Array(n);
  const dv = new Float32Array(n);
  const { g } = out;
  const diff = (i: number, s: number, green: boolean) => {
    const e =
      (cfa[i - s]! + cfa[i + s]!) / 2 + (2 * cfa[i]! - cfa[i - 2 * s]! - cfa[i + 2 * s]!) / 4;
    return green ? cfa[i]! - e : e - cfa[i]!;
  };
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const green = at(c, y, x) === 1;
      dh[i] = diff(i, 1, green);
      dv[i] = diff(i, w, green);
    }
  const k = [4, 9, 15, 23, 26, 23, 15, 9, 4].map((v) => v / 128);
  const smooth = (d: Float32Array, s: number) => {
    const o = new Float32Array(n);
    for (let y = 6; y < h - 6; y++)
      for (let x = 6; x < w - 6; x++) {
        const i = y * w + x;
        let v = 0;
        for (let j = -4; j <= 4; j++) v += k[j + 4]! * (d[i + j * s] ?? 0);
        o[i] = v;
      }
    return o;
  };
  const sh = smooth(dh, 1);
  const sv = smooth(dv, w);
  const one = (d: Float32Array, m: Float32Array, i: number, s: number): [number, number] => {
    let mean = 0;
    for (let j = -4; j <= 4; j++) mean += m[i + j * s]!;
    mean /= 9;
    let sig = 1e-7;
    let noise = 1e-7;
    for (let j = -4; j <= 4; j++) {
      sig += (m[i + j * s]! - mean) ** 2;
      noise += (d[i + j * s]! - m[i + j * s]!) ** 2;
    }
    return [mean + (sig / (sig + noise)) * (d[i]! - mean), (sig * noise) / (sig + noise)];
  };
  for (let y = 11; y < h - 11; y++)
    for (let x = 11; x < w - 11; x++) {
      const i = y * w + x;
      if (at(c, y, x) === 1) {
        g[i] = cfa[i]!;
        continue;
      }
      const [a, va] = one(dh, sh, i, 1);
      const [b, vb] = one(dv, sv, i, w);
      g[i] = cfa[i]! + (a * vb + b * va) / (va + vb);
    }
  fillFromGreen(cfa, w, h, c, out);
};
