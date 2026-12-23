/** Deterministic randomness: the same numbers on every device and in every export. */

/** 0 up to 1, from whole numbers. */
export function hash(a: number, b = 0, c = 0): number {
  let h =
    Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(c | 0, 0xc2b2ae3d);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** Smooth movement between -1 and 1 along `x`; `row` and `seed` pick independent ones. */
export function noise(x: number, row = 0, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const k = f * f * f * (f * (f * 6 - 15) + 10);
  const a = hash(i, row, seed);
  const b = hash(i + 1, row, seed);
  return (a + (b - a) * k) * 2 - 1;
}

/** The numbers 0 to n-1 in an order decided by `seed`. */
export function shuffled(n: number, seed: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(hash(i, seed, 7) * (i + 1));
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  return order;
}
