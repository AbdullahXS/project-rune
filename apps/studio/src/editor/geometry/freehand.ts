/** A hand-drawn line as few smooth curves: the pencil's points in, cubic Béziers out. */
import type { Point } from "./rect.ts";

export type Curve = readonly [Point, Point, Point, Point];

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const times = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const length = (a: Point) => Math.hypot(a.x, a.y);
const unit = (a: Point): Point => {
  const l = length(a);
  return l < 1e-9 ? { x: 0, y: 0 } : times(a, 1 / l);
};

export function curveAt([a, b, c, d]: Curve, t: number): Point {
  const s = 1 - t;
  return add(
    add(times(a, s * s * s), times(b, 3 * s * s * t)),
    add(times(c, 3 * s * t * t), times(d, t * t * t)),
  );
}

/** Least-squares handles for the points at parameters `u`, with fixed end directions. */
function generate(points: readonly Point[], u: readonly number[], t1: Point, t2: Point): Curve {
  const first = points[0]!;
  const last = points.at(-1)!;
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = 0; i < points.length; i++) {
    const t = u[i]!;
    const s = 1 - t;
    const a1 = times(t1, 3 * s * s * t);
    const a2 = times(t2, 3 * s * t * t);
    const flat = curveAt([first, first, last, last], t);
    const rest = sub(points[i]!, flat);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    x0 += dot(a1, rest);
    x1 += dot(a2, rest);
  }
  const det = c00 * c11 - c01 * c01;
  const span = length(sub(last, first));
  let l = Math.abs(det) < 1e-12 ? 0 : (x0 * c11 - x1 * c01) / det;
  let r = Math.abs(det) < 1e-12 ? 0 : (c00 * x1 - c01 * x0) / det;
  // Handles that point backwards or run away mean the fit is degenerate: use a third of the span.
  if (l < span * 1e-3 || r < span * 1e-3 || l > span * 6 || r > span * 6) l = r = span / 3;
  return [first, add(first, times(t1, l)), add(last, times(t2, r)), last];
}

/** One Newton step towards the parameter nearest to the point. */
function nearer(curve: Curve, p: Point, t: number): number {
  const [a, b, c, d] = curve;
  const s = 1 - t;
  const at = sub(curveAt(curve, t), p);
  const d1 = times(
    add(add(times(sub(b, a), s * s), times(sub(c, b), 2 * s * t)), times(sub(d, c), t * t)),
    3,
  );
  const d2 = times(
    add(times(add(sub(c, times(b, 2)), a), s), times(add(sub(d, times(c, 2)), b), t)),
    6,
  );
  const below = dot(d1, d1) + dot(at, d2);
  return Math.abs(below) < 1e-12 ? t : Math.min(1, Math.max(0, t - dot(at, d1) / below));
}

function fit(points: readonly Point[], t1: Point, t2: Point, error: number, out: Curve[]): void {
  const first = points[0]!;
  const last = points.at(-1)!;
  if (points.length === 2) {
    const third = length(sub(last, first)) / 3;
    out.push([first, add(first, times(t1, third)), add(last, times(t2, third)), last]);
    return;
  }
  let u = [0];
  for (let i = 1; i < points.length; i++) {
    u.push(u[i - 1]! + length(sub(points[i]!, points[i - 1]!)));
  }
  const total = u.at(-1) || 1;
  u = u.map((v) => v / total);
  let split = points.length >> 1;
  for (let round = 0; round < 5; round++) {
    const curve = generate(points, u, t1, t2);
    let worst = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const gap = sub(curveAt(curve, u[i]!), points[i]!);
      const distance = dot(gap, gap);
      if (distance > worst) {
        worst = distance;
        split = i;
      }
    }
    if (worst <= error * error) {
      out.push(curve);
      return;
    }
    if (worst > error * error * 16) break;
    u = u.map((t, i) => nearer(curve, points[i]!, t));
  }
  const middle = unit(sub(points[split - 1]!, points[split + 1]!));
  const tangent = length(middle) === 0 ? unit(sub(points[split - 1]!, points[split]!)) : middle;
  fit(points.slice(0, split + 1), t1, tangent, error, out);
  fit(points.slice(split), times(tangent, -1), t2, error, out);
}

/** `error` is the largest distance, in pixels, the curve may stray from the hand. */
export function fitCurves(input: readonly Point[], error: number): Curve[] {
  const points = input.filter(
    (p, i) => i === 0 || Math.hypot(p.x - input[i - 1]!.x, p.y - input[i - 1]!.y) > 0.5,
  );
  if (points.length < 2) return [];
  const reach = Math.min(points.length - 1, 3);
  const out: Curve[] = [];
  fit(
    points,
    unit(sub(points[reach]!, points[0]!)),
    unit(sub(points[points.length - 1 - reach]!, points.at(-1)!)),
    Math.max(0.1, error),
    out,
  );
  return out;
}
