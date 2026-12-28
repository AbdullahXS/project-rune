/** Pictures with a known answer: hair over a background, mixed from the exact shares. */
import type { Field, Pixels } from "../src/pixels.ts";

export function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise between -1 and 1. */
export function noise(w: number, h: number, cell: number, seed: number): Float32Array {
  const r = random(seed);
  const gw = Math.ceil(w / cell) + 2;
  const grid = Float32Array.from({ length: gw * (Math.ceil(h / cell) + 2) }, () => r() * 2 - 1);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = Math.floor(x / cell);
      const gy = Math.floor(y / cell);
      const fx = x / cell - gx;
      const fy = y / cell - gy;
      const at = (i: number, j: number) => grid[(gy + j) * gw + gx + i] as number;
      out[y * w + x] =
        (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) +
        (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
    }
  }
  return out;
}

export interface Hair {
  picture: Pixels;
  /** The true shares. */
  truth: Field;
  /** What a model would say: the truth, small and blurred, single hairs gone. */
  mask: Field;
  subject: Float32Array;
}

export function hair(
  size: number,
  options: { subject: number[]; ground: number[]; texture: number; seed?: number; mask?: number },
): Hair {
  const r = random(options.seed ?? 1);
  const truth = new Float32Array(size * size);
  const c = size / 2;
  const R = size * 0.26;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      truth[y * size + x] = Math.max(0, Math.min(1, R - Math.hypot(x - c, y - c) + 0.5));
    }
  }
  for (let k = 0; k < 260; k++) {
    let angle = r() * Math.PI * 2;
    let x = c + Math.cos(angle) * R * 0.97;
    let y = c + Math.sin(angle) * R * 0.97;
    const bend = (r() - 0.5) * 0.05;
    const length = size * (0.03 + r() * 0.05);
    const thick = 0.5 + r() * 0.8;
    for (let s = 0; s < length; s += 0.5) {
      x += Math.cos(angle) * 0.5;
      y += Math.sin(angle) * 0.5;
      angle += bend;
      const t = thick * (1 - (s / length) * 0.6);
      for (let py = Math.floor(y - 2); py <= y + 2; py++) {
        for (let px = Math.floor(x - 2); px <= x + 2; px++) {
          if (px < 0 || py < 0 || px >= size || py >= size) continue;
          const v = Math.max(0, Math.min(1, t - Math.hypot(px - x, py - y) + 0.5));
          const i = py * size + px;
          truth[i] = Math.max(truth[i] as number, v);
        }
      }
    }
  }
  const na = noise(size, size, 5, 11);
  const nb = noise(size, size, 17, 12);
  const nc = noise(size, size, 6, 13);
  const data = new Uint8ClampedArray(size * size * 4);
  const subject = new Float32Array(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    const a = truth[i] as number;
    for (let k = 0; k < 3; k++) {
      const f = (options.subject[k] as number) + (nc[i] as number) * 12;
      const b =
        (options.ground[k] as number) + ((na[i] as number) + (nb[i] as number)) * options.texture;
      subject[i * 3 + k] = Math.max(0, Math.min(255, f));
      data[i * 4 + k] = f * a + b * (1 - a) + (r() - 0.5) * 4;
    }
    data[i * 4 + 3] = 255;
  }
  const m = options.mask ?? Math.round(size / 4);
  const step = size / m;
  const small = new Float32Array(m * m);
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < m; x++) {
      let sum = 0;
      let n = 0;
      for (let v = Math.floor((y - 0.5) * step); v < (y + 1.5) * step; v++) {
        for (let u = Math.floor((x - 0.5) * step); u < (x + 1.5) * step; u++) {
          if (u < 0 || v < 0 || u >= size || v >= size) continue;
          sum += truth[v * size + u] as number;
          n++;
        }
      }
      // Models push towards yes or no.
      small[y * m + x] = 1 / (1 + Math.exp(-((sum / n - 0.5) * 9)));
    }
  }
  return {
    picture: { width: size, height: size, data },
    truth: { width: size, height: size, data: truth },
    mask: { width: m, height: m, data: small },
    subject,
  };
}

/** Mean difference to the truth, 0 to 1, where the truth or the mask is neither 0 nor 1. */
export function bandError(got: ArrayLike<number>, scale: number, scene: Hair): number {
  const { truth } = scene;
  const size = truth.width;
  const c = size / 2;
  let sum = 0;
  let n = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c) / size;
      if (d < 0.24 || d > 0.35) continue;
      sum += Math.abs((got[y * size + x] as number) / scale - (truth.data[y * size + x] as number));
      n++;
    }
  }
  return sum / n;
}
