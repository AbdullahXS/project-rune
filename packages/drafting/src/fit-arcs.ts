/**
 * Ellipses and splines as arcs. Pairs of arcs that share the direction of the curve at every joint
 * stay smooth and need far fewer pieces than straight lines for the same error.
 */
import {
  type ArcSeg,
  add,
  angleOf,
  cross,
  dist,
  dot,
  lerp,
  mul,
  nearest,
  type P,
  type Seg,
  sub,
  TAU,
  turn,
  unit,
} from "./geom.ts";

/** A place on the curve and the direction it runs in. */
export type Curve = (t: number) => { p: P; d: P };

/** The arc from `a`, leaving in direction `d`, to `b`. */
function arcFrom(a: P, d: P, b: P): Seg {
  const v = sub(b, a);
  const side = cross(d, v);
  const l2 = dot(v, v);
  if (Math.abs(side) <= 1e-9 * l2 ** 0.5 || l2 === 0) return { k: "l", a, b };
  const signed = l2 / (2 * side);
  const c = add(a, mul([-d[1], d[0]], signed));
  const a0 = angleOf(sub(a, c));
  const swing = turn(angleOf(sub(b, c)) - a0);
  return { k: "a", c, r: Math.abs(signed), a0, sweep: signed > 0 ? swing : swing - TAU } as ArcSeg;
}

function biarc(p0: P, d0: P, p1: P, d1: P): Seg[] {
  const v = sub(p1, p0);
  const t = add(d0, d1);
  const den = 2 * (1 - dot(d0, d1));
  const vt = dot(v, t);
  let k: number;
  if (den > 1e-12) k = (-vt + Math.sqrt(vt * vt + den * dot(v, v))) / den;
  else {
    const across = 4 * dot(v, d1);
    if (Math.abs(across) < 1e-12) return [{ k: "l", a: p0, b: p1 }];
    k = dot(v, v) / across;
  }
  if (!(k > 0) || !Number.isFinite(k)) return [{ k: "l", a: p0, b: p1 }];
  const joint = lerp(add(p0, mul(d0, k)), sub(p1, mul(d1, k)), 0.5);
  const first = arcFrom(p0, d0, joint);
  const last = arcFrom(p1, mul(d1, -1), joint);
  return [
    first,
    last.k === "l"
      ? { k: "l", a: last.b, b: last.a }
      : { ...last, a0: last.a0 + last.sweep, sweep: -last.sweep },
  ];
}

/** Arcs along a curve that stay within `error` of it, at most `most` of them. */
export function arcsAlong(
  curve: Curve,
  from: number,
  to: number,
  error: number,
  most = 2000,
): Seg[] {
  const out: Seg[] = [];
  const go = (t0: number, t1: number, depth: number) => {
    const [a, b] = [curve(t0), curve(t1)];
    const pieces = biarc(a.p, unit(a.d), b.p, unit(b.d)).filter(
      (s) => s.k === "l" || (s.r < 1e9 && Math.abs(s.sweep) < Math.PI * 1.5),
    );
    const worst =
      pieces.length === 0
        ? Infinity
        : Math.max(
            ...[1, 2, 3, 4, 5, 6, 7].map((i) => {
              const { p } = curve(t0 + ((t1 - t0) * i) / 8);
              return Math.min(...pieces.map((s) => nearest(s, p).d));
            }),
          );
    if (worst <= error || depth >= 14 || out.length >= most) {
      if (worst <= error * 10) out.push(...pieces);
      else if (dist(a.p, b.p) > 0) out.push({ k: "l", a: a.p, b: b.p });
      return;
    }
    const mid = (t0 + t1) / 2;
    go(t0, mid, depth + 1);
    go(mid, t1, depth + 1);
  };
  go(from, to, 0);
  return out;
}

/** An ellipse around `c` with half axis `major` and the other `ratio` as long, to its left. */
export const ellipse = (c: P, major: P, ratio: number): Curve => {
  const minor: P = [-major[1] * ratio, major[0] * ratio];
  return (t) => {
    const [cos, sin] = [Math.cos(t), Math.sin(t)];
    return {
      p: [c[0] + major[0] * cos + minor[0] * sin, c[1] + major[1] * cos + minor[1] * sin],
      d: [minor[0] * cos - major[0] * sin, minor[1] * cos - major[1] * sin],
    };
  };
};

/** A B-spline with weights, by de Boor's rule; the direction comes from the same triangle. */
export function spline(
  degree: number,
  knots: readonly number[],
  points: readonly P[],
  weights?: readonly number[],
): Curve {
  const n = points.length;
  return (t) => {
    let k = degree;
    while (k < n - 1 && t >= (knots[k + 1] as number)) k++;
    const at = Array.from({ length: degree + 1 }, (_, j) => {
      const i = Math.max(0, Math.min(n - 1, j + k - degree));
      const w = weights?.[i] ?? 1;
      const p = points[i] as P;
      return [p[0] * w, p[1] * w, w] as [number, number, number];
    });
    let slope: [number, number, number] = [0, 0, 0];
    for (let r = 1; r <= degree; r++) {
      if (r === degree) {
        const [a, b] = [at[degree - 1], at[degree]] as [
          [number, number, number],
          [number, number, number],
        ];
        const span = (knots[k + 1] as number) - (knots[k] as number) || 1;
        slope = [0, 1, 2].map(
          (x) => ((b[x] as number) - (a[x] as number)) * (degree / span),
        ) as typeof slope;
      }
      for (let j = degree; j >= r; j--) {
        const i = j + k - degree;
        const [lo, hi] = [knots[i] as number, knots[i + degree - r + 1] as number];
        const f = hi > lo ? (t - lo) / (hi - lo) : 0;
        const [a, b] = [at[j - 1], at[j]] as [[number, number, number], [number, number, number]];
        at[j] = [0, 1, 2].map(
          (x) => (a[x] as number) * (1 - f) + (b[x] as number) * f,
        ) as typeof slope;
      }
    }
    const [x, y, w] = at[degree] as [number, number, number];
    return {
      p: [x / w, y / w],
      d: [(slope[0] - (x / w) * slope[2]) / w, (slope[1] - (y / w) * slope[2]) / w],
    };
  };
}

/** A smooth curve through points, where a file gives only those. */
export function throughPoints(points: readonly P[], closed: boolean): Curve {
  const n = points.length;
  const at = (i: number): P =>
    closed
      ? (points[((i % n) + n) % n] as P)
      : i < 0
        ? sub(mul(points[0] as P, 2), points[1] as P)
        : i >= n
          ? sub(mul(points[n - 1] as P, 2), points[n - 2] as P)
          : (points[i] as P);
  return (t) => {
    const i = Math.min(Math.floor(t), closed ? n - 1 : n - 2);
    const u = t - i;
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const m1 = mul(sub(p2, p0), 0.5);
    const m2 = mul(sub(p3, p1), 0.5);
    const mix = (a: number, b: number, c: number, d: number): P =>
      add(add(mul(p1, a), mul(m1, b)), add(mul(p2, c), mul(m2, d)));
    return {
      p: mix(
        2 * u ** 3 - 3 * u * u + 1,
        u ** 3 - 2 * u * u + u,
        3 * u * u - 2 * u ** 3,
        u ** 3 - u * u,
      ),
      d: mix(6 * u * u - 6 * u, 3 * u * u - 4 * u + 1, 6 * u - 6 * u * u, 3 * u * u - 2 * u),
    };
  };
}
