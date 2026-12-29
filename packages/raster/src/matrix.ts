/** Moving, turning, stretching and slanting, as six numbers. */
import type { Point } from "./transform.ts";

/** `x' = a x + c y + e`, `y' = b x + d y + f`: from the source to the layer's own pixels. */
export type Matrix = readonly [number, number, number, number, number, number];
export const STAYS: Matrix = [1, 0, 0, 1, 0, 0];
export const moved = ([a, b, c, d, e, f]: Matrix, x: number, y: number): Matrix => [
  a,
  b,
  c,
  d,
  e + x,
  f + y,
];
export const onMatrix = ([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point => ({
  x: a * x + c * y + e,
  y: b * x + d * y + f,
});
/** First `inner`, then `outer`. */
export const after = (outer: Matrix, inner: Matrix): Matrix => {
  const o = onMatrix(outer, { x: inner[4], y: inner[5] });
  const [a, b, c, d] = outer;
  return [
    a * inner[0] + c * inner[1],
    b * inner[0] + d * inner[1],
    a * inner[2] + c * inner[3],
    b * inner[2] + d * inner[3],
    o.x,
    o.y,
  ];
};
