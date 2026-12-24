/** Seeded numbers. The same seed always gives the same stream. */
export interface Random {
  (): number;
  range(min: number, max: number): number;
  int(min: number, max: number): number;
  pick<T>(list: readonly T[]): T;
  chance(p: number): boolean;
}

export function random(seed: number): Random {
  let a = (seed >>> 0) ^ 0x9e3779b9;
  const next = (() => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Random;
  next.range = (min, max) => min + (max - min) * next();
  next.int = (min, max) => Math.floor(min + (max - min + 1) * next());
  next.pick = (list) => list[Math.floor(next() * list.length)] as never;
  next.chance = (p) => next() < p;
  return next;
}

/** A repeatable value in 0..1 for a grid point. */
export function hash(x: number, y: number, seed: number): number {
  let h =
    Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrap = (v: number, period: number) => ((v % period) + period) % period;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise that repeats after `px` by `py` cells, so what is made of it tiles. */
export function noise(x: number, y: number, px: number, py: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const x0 = wrap(xi, px);
  const x1 = wrap(xi + 1, px);
  const y0 = wrap(yi, py);
  const y1 = wrap(yi + 1, py);
  const top = hash(x0, y0, seed) * (1 - u) + hash(x1, y0, seed) * u;
  const low = hash(x0, y1, seed) * (1 - u) + hash(x1, y1, seed) * u;
  return top * (1 - v) + low * v;
}

/** Several octaves of noise, 0..1. `u` and `v` run over one tile; `fx` and `fy` are whole. */
export function fbm(
  u: number,
  v: number,
  fx: number,
  fy: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    const s = 1 << i;
    sum += amplitude * noise(u * fx * s, v * fy * s, fx * s, fy * s, seed + i * 101);
    total += amplitude;
    amplitude *= 0.5;
  }
  return sum / total;
}
