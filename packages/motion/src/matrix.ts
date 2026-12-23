import type { Vec2 } from "@rune/document";

/** Affine matrix as in CSS and canvas: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The result applies `n` first, then `m`. */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export const apply = (m: Matrix, [x, y]: Vec2): Vec2 => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/** Null when the matrix flattens everything (a scale of zero). */
export function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(1 / det)) return null;
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

export function transformMatrix(t: {
  anchor: Vec2;
  position: Vec2;
  scale: Vec2;
  rotation: number;
}): Matrix {
  const r = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const a = cos * t.scale[0];
  const b = sin * t.scale[0];
  const c = -sin * t.scale[1];
  const d = cos * t.scale[1];
  return [
    a,
    b,
    c,
    d,
    t.position[0] - a * t.anchor[0] - c * t.anchor[1],
    t.position[1] - b * t.anchor[0] - d * t.anchor[1],
  ];
}

/** Largest stretch the matrix applies in any direction: how sharp a source must be drawn. */
export function maxScale(m: Matrix): number {
  const p = m[0] * m[0] + m[1] * m[1];
  const q = m[2] * m[2] + m[3] * m[3];
  const r = m[0] * m[2] + m[1] * m[3];
  return Math.sqrt((p + q + Math.sqrt((p - q) ** 2 + 4 * r * r)) / 2);
}
