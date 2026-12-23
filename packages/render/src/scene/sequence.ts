/**
 * The fixed points a frame's renders take: Owen-scrambled Sobol (0,2), padded and shuffled per
 * use (Burley 2020). Each use (lens, light, shutter) is well spread on its own and unrelated to the
 * others, and nothing depends on a clock or on what was drawn before.
 */
const reverse = (x: number) => {
  let v = x >>> 0;
  v = ((v >>> 1) & 0x55555555) | ((v & 0x55555555) << 1);
  v = ((v >>> 2) & 0x33333333) | ((v & 0x33333333) << 2);
  v = ((v >>> 4) & 0x0f0f0f0f) | ((v & 0x0f0f0f0f) << 4);
  v = ((v >>> 8) & 0x00ff00ff) | ((v & 0x00ff00ff) << 8);
  return ((v >>> 16) | (v << 16)) >>> 0;
};

const scramble = (x: number, seed: number) => {
  let v = (reverse(x) + seed) >>> 0;
  v = (v ^ Math.imul(v, 0x6c50b47c)) >>> 0;
  v = (v ^ Math.imul(v, 0xb82f1e52)) >>> 0;
  v = (v ^ Math.imul(v, 0xc7afe638)) >>> 0;
  v = (v ^ Math.imul(v, 0x8d22f6e6)) >>> 0;
  return reverse(v);
};

const mix = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ b;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

const sobol = (index: number) => {
  let r = 0;
  for (let i = index >>> 0, v = 0x80000000; i; i >>>= 1, v ^= v >>> 1) if (i & 1) r ^= v;
  return r >>> 0;
};

/** What a point is used for. Each light adds its own number to `light`. */
export const STREAM = {
  pixel: 1,
  lens: 2,
  shutter: 3,
  dome: 4,
  sky: 5,
  rough: 6,
  light: 100,
} as const;

/** Point `i` of a use, both numbers in [0, 1). */
export function sample2(i: number, stream: number): [number, number] {
  const index = scramble(i, mix(stream, 1));
  return [
    scramble(reverse(index), mix(stream, 2)) / 2 ** 32,
    scramble(sobol(index), mix(stream, 3)) / 2 ** 32,
  ];
}

/** The unit square onto the unit disk without bunching (Shirley's concentric map). */
export function disk([u, v]: [number, number]): [number, number] {
  const a = u * 2 - 1;
  const b = v * 2 - 1;
  if (a === 0 && b === 0) return [0, 0];
  const wide = Math.abs(a) > Math.abs(b);
  const r = wide ? a : b;
  const t = wide ? (Math.PI / 4) * (b / a) : Math.PI / 2 - (Math.PI / 4) * (a / b);
  return [r * Math.cos(t), r * Math.sin(t)];
}

/** Evenly over the whole sphere. */
export function sphere([u, v]: [number, number]): [number, number, number] {
  const y = 1 - 2 * u;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return [r * Math.cos(2 * Math.PI * v), y, r * Math.sin(2 * Math.PI * v)];
}
