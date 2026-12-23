import type { VectorNode } from "@rune/document";

export interface Point {
  x: number;
  y: number;
}

/** SVG matrix order: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export type Transform = NonNullable<VectorNode["transform"]>;

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `multiply(outer, inner)` applies `inner` first. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export const applyMatrix = (m: Matrix, p: Point): Point => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});

export function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export const translation = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scaling = (sx: number, sy: number): Matrix => [sx, 0, 0, sy, 0, 0];
export function rotation(degrees: number): Matrix {
  const r = (degrees * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [cos, sin, -sin, cos, 0, 0];
}

/** A node transform means: translate(x,y) rotate(rotate) scale(scaleX,scaleY), in that order. */
export function matrixOf(t: Transform | undefined): Matrix {
  if (!t) return IDENTITY;
  return multiply(multiply(translation(t.x, t.y), rotation(t.rotate)), scaling(t.scaleX, t.scaleY));
}

/** Inverse of `matrixOf`. Null when the matrix skews (or collapses) and so cannot be expressed. */
export function decompose(m: Matrix): Transform | null {
  const [a, b, c, d, e, f] = m;
  const scaleX = Math.hypot(a, b);
  if (scaleX < 1e-9) return null;
  const det = a * d - b * c;
  const scaleY = det / scaleX;
  // The second column must be perpendicular to the first, otherwise it is a skew.
  if (Math.abs(a * c + b * d) > 1e-6 * scaleX * Math.max(1, Math.hypot(c, d))) return null;
  const rotate = (Math.atan2(b, a) * 180) / Math.PI;
  if (Math.abs(scaleX) > 100 || Math.abs(scaleY) > 100) return null;
  return { x: e, y: f, rotate, scaleX, scaleY };
}

/** Effective transform of `child` inside `parent`; null when the result would need a skew. */
export const composeTransforms = (
  parent: Transform | undefined,
  child: Transform | undefined,
): Transform | null => decompose(multiply(matrixOf(parent), matrixOf(child)));

export const isIdentity = (m: Matrix): boolean =>
  m.every((v, i) => Math.abs(v - (IDENTITY[i] as number)) < 1e-9);
