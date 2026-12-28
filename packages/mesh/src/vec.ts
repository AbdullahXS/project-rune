/** Small vector arithmetic on plain triples. */
export type V3 = [number, number, number];

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const distance = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const mix = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const unit = (a: V3, fallback: V3 = [0, 0, 0]): V3 => {
  const size = length(a);
  return size > 1e-300 ? [a[0] / size, a[1] / size, a[2] / size] : fallback;
};
/** Some direction across `a`. */
export const across = (a: V3): V3 =>
  unit(cross(a, Math.abs(a[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0]), [1, 0, 0]);

/** Column-major 4 × 4, as everywhere in Rune. */
export type M4 = ArrayLike<number>;
export const place = (m: M4, p: V3): V3 => [
  m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
  m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
  m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
];
export const determinant = (m: M4) =>
  m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) -
  m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) +
  m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);

/**
 * The shortest `d` with `d · normal = value` for every row, as nearly as possible. Exact while the
 * rows do not contradict each other: a corner of three planes moves so that each moves by its value.
 */
export function solveOffset(rows: readonly { n: V3; value: number; weight?: number }[]): V3 {
  // Normal equations with a small pull towards zero, solved by Cramer's rule.
  let [xx, xy, xz, yy, yz, zz, bx, by, bz] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const { n, value, weight = 1 } of rows) {
    xx += n[0] * n[0] * weight;
    xy += n[0] * n[1] * weight;
    xz += n[0] * n[2] * weight;
    yy += n[1] * n[1] * weight;
    yz += n[1] * n[2] * weight;
    zz += n[2] * n[2] * weight;
    bx += n[0] * value * weight;
    by += n[1] * value * weight;
    bz += n[2] * value * weight;
    total += weight;
  }
  const pull = total * 1e-7 + 1e-30;
  xx += pull;
  yy += pull;
  zz += pull;
  const c0 = yy * zz - yz * yz;
  const c1 = xz * yz - xy * zz;
  const c2 = xy * yz - xz * yy;
  const det = xx * c0 + xy * c1 + xz * c2;
  if (!(Math.abs(det) > 0)) return [0, 0, 0];
  return [
    (bx * c0 + by * c1 + bz * c2) / det,
    (bx * c1 + by * (xx * zz - xz * xz) + bz * (xy * xz - xx * yz)) / det,
    (bx * c2 + by * (xy * xz - xx * yz) + bz * (xx * yy - xy * xy)) / det,
  ];
}
