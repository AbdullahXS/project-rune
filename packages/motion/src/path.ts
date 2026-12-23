import type { BezierPath, Vec2 } from "@rune/document";

type Point = BezierPath["points"][number];
export type Cubic = readonly [Vec2, Vec2, Vec2, Vec2];

const add = (a: Vec2, b: Vec2 | undefined): Vec2 => (b ? [a[0] + b[0], a[1] + b[1]] : a);
const minus = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixVec = (a: Vec2, b: Vec2, t: number): Vec2 => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
];

/** A curve in the plane or in space. */
type Curve<V> = readonly [V, V, V, V];
type Point23 = readonly number[];

export function cubicAt<V extends Point23>([a, b, c, d]: Curve<V>, t: number): V {
  const r = 1 - t;
  const w = [r * r * r, 3 * r * r * t, 3 * r * t * t, t * t * t] as const;
  return a.map(
    (_, i) =>
      w[0] * (a[i] as number) +
      w[1] * (b[i] as number) +
      w[2] * (c[i] as number) +
      w[3] * (d[i] as number),
  ) as unknown as V;
}
const distance = (a: Point23, b: Point23) => Math.hypot(...a.map((v, i) => v - (b[i] as number)));

const STEPS = 64;
/** The point after `fraction` of the curve's length, so speed is even along a bent path. */
export function cubicAtLength<V extends Point23>(curve: Curve<V>, fraction: number): V {
  // Overshoot continues straight on from the end of the path.
  if (fraction <= 0 || fraction >= 1) {
    const end = fraction <= 0 ? curve[0] : curve[3];
    if (fraction === 0 || fraction === 1) return end;
    const near = cubicAt(curve, fraction < 0 ? 1e-3 : 1 - 1e-3);
    const size = distance(end, near) || 1;
    const far = Math.abs(fraction < 0 ? fraction : fraction - 1) * cubicLength(curve);
    return end.map((v, i) => v + ((v - (near[i] as number)) / size) * far) as unknown as V;
  }
  const total = [0];
  let last = curve[0];
  for (let i = 1; i <= STEPS; i++) {
    const p = cubicAt(curve, i / STEPS);
    total.push((total[i - 1] as number) + distance(p, last));
    last = p;
  }
  const goal = fraction * (total[STEPS] as number);
  let i = 1;
  while (i < STEPS && (total[i] as number) < goal) i++;
  const from = total[i - 1] as number;
  const span = (total[i] as number) - from;
  return cubicAt(curve, (i - 1 + (span > 0 ? (goal - from) / span : 0)) / STEPS);
}

export function cubicLength<V extends Point23>(curve: Curve<V>): number {
  let sum = 0;
  let last = curve[0];
  for (let i = 1; i <= STEPS; i++) {
    const p = cubicAt(curve, i / STEPS);
    sum += distance(p, last);
    last = p;
  }
  return sum;
}

/** The same outline with exactly `count` points, by splitting its longest pieces. */
function withPoints(path: BezierPath, count: number): BezierPath {
  const points: Point[] = path.points.map((q) => ({ ...q }));
  if (points.length < 2) {
    while (points.length < count) points.push({ ...(points[0] as Point) });
    return { closed: path.closed, points };
  }
  const segment = (i: number): Cubic => {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    return [a.p, add(a.p, a.o), add(b.p, b.i), b.p];
  };
  while (points.length < count) {
    const segments = path.closed ? points.length : points.length - 1;
    let longest = 0;
    let size = -1;
    for (let i = 0; i < segments; i++) {
      const length = cubicLength(segment(i));
      if (length > size) [longest, size] = [i, length];
    }
    const [a, b, c, d] = segment(longest);
    const ab = mixVec(a, b, 0.5);
    const bc = mixVec(b, c, 0.5);
    const cd = mixVec(c, d, 0.5);
    const abc = mixVec(ab, bc, 0.5);
    const bcd = mixVec(bc, cd, 0.5);
    const mid = mixVec(abc, bcd, 0.5);
    const j = (longest + 1) % points.length;
    points[longest] = { ...(points[longest] as Point), o: minus(ab, a) };
    points[j] = { ...(points[j] as Point), i: minus(cd, d) };
    points.splice(longest + 1, 0, { p: mid, i: minus(abc, mid), o: minus(bcd, mid) });
  }
  return { closed: path.closed, points };
}

const ZERO: Vec2 = [0, 0];
/** Morph between outlines. Different point counts are matched by splitting, never by dropping. */
export function mixPath(a: BezierPath, b: BezierPath, t: number): BezierPath {
  const count = Math.max(a.points.length, b.points.length);
  const from = a.points.length === count ? a : withPoints(a, count);
  const to = b.points.length === count ? b : withPoints(b, count);
  return {
    closed: t < 0.5 ? a.closed : b.closed,
    points: from.points.map((q, i) => {
      const r = to.points[i] as Point;
      return {
        p: mixVec(q.p, r.p, t),
        ...((q.i || r.i) && { i: mixVec(q.i ?? ZERO, r.i ?? ZERO, t) }),
        ...((q.o || r.o) && { o: mixVec(q.o ?? ZERO, r.o ?? ZERO, t) }),
      };
    }),
  };
}

/** SVG path data. */
export function pathData(path: BezierPath): string {
  const [first] = path.points;
  if (!first) return "";
  const f = (v: Vec2) => `${Math.round(v[0] * 1000) / 1000} ${Math.round(v[1] * 1000) / 1000}`;
  let d = `M${f(first.p)}`;
  const line = (a: Point, b: Point) =>
    a.o || b.i ? `C${f(add(a.p, a.o))} ${f(add(b.p, b.i))} ${f(b.p)}` : `L${f(b.p)}`;
  for (let i = 1; i < path.points.length; i++) {
    d += line(path.points[i - 1] as Point, path.points[i] as Point);
  }
  if (path.closed && path.points.length > 1) d += `${line(path.points.at(-1) as Point, first)}Z`;
  return d;
}
