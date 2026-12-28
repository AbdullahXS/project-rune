/** Path operations beyond single points: rounding, bending, fitting, outlines, line ends. */
import type { LineEnd, VectorNode } from "@rune/document";
import {
  type Anchor,
  type AnchorRef,
  cubicPoint,
  fromAnchors,
  type SubPath,
  splitCubic,
  toAnchors,
} from "./anchors.ts";
import { shapeSegments } from "./geometry.ts";
import type { Point } from "./matrix.ts";
import { applyMatrix, type Matrix } from "./matrix.ts";
import { type Cubic, type Segment, serializePath, toCubicSubpaths } from "./path.ts";

const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const len = (p: Point) => Math.hypot(p.x, p.y);
const unit = (p: Point): Point => {
  const l = len(p);
  return l < 1e-12 ? { x: 0, y: 0 } : { x: p.x / l, y: p.y / l };
};
const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

const copy = (subpaths: readonly SubPath[]) => structuredClone(subpaths as SubPath[]);

// ── points ───────────────────────────────────────────────────────────────────

export type PointMode = "corner" | "free" | "smooth" | "mirrored";

/** How the handles of a point behave, read from where they are. */
export function pointMode(a: Anchor): PointMode {
  if (!a.in && !a.out) return "corner";
  if (!a.smooth || !a.in || !a.out) return "free";
  const li = len(sub(a.in, a));
  const lo = len(sub(a.out, a));
  return Math.abs(li - lo) <= 0.01 * Math.max(li, lo, 1e-6) ? "mirrored" : "smooth";
}

const neighbours = (path: SubPath, i: number) => {
  const n = path.anchors.length;
  return {
    prev: path.closed ? path.anchors[(i - 1 + n) % n] : path.anchors[i - 1],
    next: path.closed ? path.anchors[(i + 1) % n] : path.anchors[i + 1],
  };
};

export function setPointMode(
  subpaths: readonly SubPath[],
  refs: readonly AnchorRef[],
  mode: PointMode,
): SubPath[] {
  const out = copy(subpaths);
  for (const ref of refs) {
    const path = out[ref.subpath];
    const a = path?.anchors[ref.anchor];
    if (!path || !a) continue;
    if (mode === "corner") {
      delete a.in;
      delete a.out;
      a.smooth = false;
      continue;
    }
    if (mode === "free") {
      a.smooth = false;
      continue;
    }
    const { prev, next } = neighbours(path, ref.anchor);
    // The direction the point already has, or the line between its neighbours.
    let direction = unit(sub(a.out ?? a, a.in ?? a));
    if (len(direction) === 0) direction = unit(sub(next ?? a, prev ?? a));
    if (len(direction) === 0) continue;
    let before = a.in ? len(sub(a.in, a)) : prev ? len(sub(prev, a)) / 3 : 0;
    let after = a.out ? len(sub(a.out, a)) : next ? len(sub(next, a)) / 3 : 0;
    if (mode === "mirrored" && prev && next) before = after = (before + after) / 2;
    if (before > 0 && prev) a.in = add(a, direction, -before);
    if (after > 0 && next) a.out = add(a, direction, after);
    a.smooth = Boolean(a.in && a.out);
    delete a.arc;
    if (next) delete next.arc;
  }
  return out;
}

/** Applies a matrix to the chosen points and their handles. */
export function transformPoints(
  subpaths: readonly SubPath[],
  refs: readonly AnchorRef[],
  matrix: Matrix,
): SubPath[] {
  const out = copy(subpaths);
  for (const ref of refs) {
    const a = out[ref.subpath]?.anchors[ref.anchor];
    if (!a) continue;
    Object.assign(a, applyMatrix(matrix, a));
    if (a.in) a.in = applyMatrix(matrix, a.in);
    if (a.out) a.out = applyMatrix(matrix, a.out);
  }
  return out;
}

export function alignPoints(
  subpaths: readonly SubPath[],
  refs: readonly AnchorRef[],
  mode: "left" | "center" | "right" | "top" | "middle" | "bottom",
): SubPath[] {
  const found = refs.flatMap((ref) => subpaths[ref.subpath]?.anchors[ref.anchor] ?? []);
  if (found.length < 2) return copy(subpaths);
  const axis = mode === "left" || mode === "center" || mode === "right" ? "x" : "y";
  const values = found.map((p) => p[axis]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const to =
    mode === "left" || mode === "top"
      ? low
      : mode === "right" || mode === "bottom"
        ? high
        : (low + high) / 2;
  let out = copy(subpaths);
  for (const ref of refs) {
    const a = out[ref.subpath]?.anchors[ref.anchor];
    if (!a) continue;
    const by = to - a[axis];
    out = transformPoints(out, [ref], axis === "x" ? [1, 0, 0, 1, by, 0] : [1, 0, 0, 1, 0, by]);
  }
  return out;
}

/** The side that leaves `anchors[segment]`, as one cubic. Null for arcs. */
function side(path: SubPath, segment: number) {
  const from = path.anchors[segment];
  const to = path.anchors[(segment + 1) % path.anchors.length];
  if (!from || !to || (segment === path.anchors.length - 1 && !path.closed)) return null;
  return { from, to };
}

/** Arcs in a path as curves, so that every side has two handles. */
export const withoutArcs = (subpaths: readonly SubPath[]): SubPath[] =>
  toAnchors(
    fromAnchors(subpaths).reduce<{ out: Segment[]; at: Point; start: Point }>(
      (state, s) => {
        if (s.type === "A") {
          const pieces = toCubicSubpaths([{ type: "M", x: state.at.x, y: state.at.y }, s])[0];
          for (const [, c1, c2, end] of pieces?.curves ?? []) {
            state.out.push({
              type: "C",
              x1: c1.x,
              y1: c1.y,
              x2: c2.x,
              y2: c2.y,
              x: end.x,
              y: end.y,
            });
          }
        } else state.out.push(s);
        if (s.type === "Z") state.at = state.start;
        else state.at = { x: s.x, y: s.y };
        if (s.type === "M") state.start = state.at;
        return state;
      },
      { out: [], at: { x: 0, y: 0 }, start: { x: 0, y: 0 } },
    ).out,
  );

/** Pulls the outline at `t` of one side by `by`; a straight side turns into a curve. */
export function bendSegment(
  subpaths: readonly SubPath[],
  ref: { subpath: number; segment: number; t: number },
  by: Point,
): SubPath[] {
  const out = copy(subpaths);
  const path = out[ref.subpath];
  const s = path && side(path, ref.segment);
  if (!s || s.to.arc) return out;
  const t = Math.max(0.1, Math.min(0.9, ref.t));
  const b1 = 3 * (1 - t) * (1 - t) * t;
  const b2 = 3 * (1 - t) * t * t;
  const k = b1 * b1 + b2 * b2;
  const straight = !s.from.out && !s.to.in;
  const c1 = s.from.out ?? (straight ? mix(s.from, s.to, 1 / 3) : s.from);
  const c2 = s.to.in ?? (straight ? mix(s.from, s.to, 2 / 3) : s.to);
  s.from.out = add(c1, by, b1 / k);
  s.to.in = add(c2, by, b2 / k);
  // Smooth points stay smooth: the far handle turns along.
  for (const [a, moved, other] of [
    [s.from, "out", "in"],
    [s.to, "in", "out"],
  ] as const) {
    const opposite = a[other];
    const pulled = a[moved];
    if (!a.smooth || !opposite || !pulled) continue;
    a[other] = add(a, unit(sub(a, pulled)), len(sub(opposite, a)));
  }
  return out;
}

/** Point on the outline, for previews. */
export function pointOnPath(
  subpaths: readonly SubPath[],
  ref: { subpath: number; segment: number; t: number },
): Point | null {
  const path = subpaths[ref.subpath];
  const s = path && side(path, ref.segment);
  if (!s) return null;
  if (!s.from.out && !s.to.in && !s.to.arc) return mix(s.from, s.to, ref.t);
  const curves = toCubicSubpaths(
    fromAnchors([{ anchors: [{ ...s.from, in: undefined, arc: undefined }, s.to], closed: false }]),
  )[0]?.curves;
  if (!curves?.length) return null;
  const at = Math.min(curves.length - 1e-9, Math.max(0, ref.t * curves.length));
  return cubicPoint(curves[Math.floor(at)] as Cubic, at % 1);
}

export const curveLength = (c: Cubic) => {
  let total = 0;
  let last: Point = c[0];
  for (let i = 1; i <= 16; i++) {
    const p = cubicPoint(c, i / 16);
    total += len(sub(p, last));
    last = p;
  }
  return total;
};

/** The parameter at which the curve has travelled `distance`. */
export const parameterAt = (c: Cubic, distance: number) => {
  let total = 0;
  let last: Point = c[0];
  for (let i = 1; i <= 32; i++) {
    const p = cubicPoint(c, i / 32);
    const step = len(sub(p, last));
    if (total + step >= distance) return (i - 1 + (distance - total) / (step || 1)) / 32;
    total += step;
    last = p;
  }
  return 1;
};

/** Replaces corners by an arc-like curve of the given radius, limited by the sides beside them. */
export function roundPoints(
  subpaths: readonly SubPath[],
  refs: readonly AnchorRef[],
  radius: number,
): SubPath[] {
  const out = withoutArcs(subpaths);
  // Arcs became more points, so the chosen ones are found again by where they are.
  const wanted = refs.flatMap((ref) => {
    const a = subpaths[ref.subpath]?.anchors[ref.anchor];
    return a ? [{ subpath: ref.subpath, x: a.x, y: a.y }] : [];
  });
  return out.map((path, index) => {
    const { anchors, closed } = path;
    const n = anchors.length;
    const chosen = anchors.map((a, i) =>
      Boolean(
        !a.smooth &&
          (closed || (i > 0 && i < n - 1)) &&
          wanted.some((w) => w.subpath === index && Math.hypot(w.x - a.x, w.y - a.y) < 1e-6),
      ),
    );
    if (radius <= 0 || !chosen.some(Boolean)) return path;
    // Each side is cut where a rounded corner begins or ends.
    const sides = anchors.map((from, i) => {
      const to = anchors[(i + 1) % n] as Anchor;
      if (i === n - 1 && !closed) return null;
      const curve: Cubic = [from, from.out ?? from, to.in ?? to, to];
      return { curve, straight: !from.out && !to.in, length: curveLength(curve) };
    });
    const cuts = anchors.map((a, i) => {
      if (!chosen[i]) return 0;
      const before = sides[(i - 1 + n) % n];
      const after = sides[i];
      if (!before || !after) return 0;
      const u = unit(sub(cubicPoint(before.curve, 0.98), a));
      const v = unit(sub(cubicPoint(after.curve, 0.02), a));
      const angle = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)));
      if (angle > Math.PI - 0.01) return 0;
      const room = (s: { length: number }, other: boolean) => s.length * (other ? 0.4995 : 0.98);
      return Math.min(
        radius / Math.tan(angle / 2),
        room(before, Boolean(chosen[(i - 1 + n) % n])),
        room(after, Boolean(chosen[(i + 1) % n])),
      );
    });
    const next: Anchor[] = [];
    const trimmed = sides.map((s, i) => {
      if (!s) return null;
      let curve = s.curve;
      const start = cuts[i] as number;
      const end = cuts[(i + 1) % n] as number;
      if (end > 0) curve = splitCubic(curve, parameterAt(curve, s.length - end))[0];
      if (start > 0) curve = splitCubic(curve, parameterAt(curve, start))[1];
      return { ...s, curve };
    });
    anchors.forEach((a, i) => {
      const before = trimmed[(i - 1 + n) % n];
      const after = trimmed[i];
      if (!(cuts[i] as number) || !before || !after) {
        next.push({
          ...a,
          ...(before && !before.straight && { in: before.curve[2] }),
          ...(after && !after.straight && { out: after.curve[1] }),
        });
        return;
      }
      const p = before.curve[3];
      const q = after.curve[0];
      const u = unit(sub(p, before.straight ? before.curve[0] : before.curve[2]));
      const v = unit(sub(after.straight ? after.curve[3] : after.curve[1], q));
      const turn = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)));
      const chord = len(sub(p, q));
      // The handle length that makes a cubic follow a circular arc through this turn.
      const r = chord / (2 * Math.sin(turn / 2) || 1);
      const handle = (4 / 3) * Math.tan(turn / 4) * r;
      next.push({
        x: p.x,
        y: p.y,
        ...(!before.straight && { in: before.curve[2] }),
        out: add(p, u, handle),
        smooth: !before.straight,
      });
      next.push({
        x: q.x,
        y: q.y,
        in: add(q, v, -handle),
        ...(!after.straight && { out: after.curve[1] }),
        smooth: !after.straight,
      });
    });
    return { anchors: next, closed };
  });
}

// ── fitting ──────────────────────────────────────────────────────────────────

/** Points along every subpath, close enough together to follow the curves. */
export function flattenPath(
  segments: readonly Segment[],
  steps = 16,
): { points: Point[]; closed: boolean }[] {
  return toCubicSubpaths(segments).map(({ curves, closed }) => {
    const points: Point[] = curves[0] ? [curves[0][0]] : [];
    for (const c of curves) {
      const straight =
        c[0].x === c[1].x && c[0].y === c[1].y && c[2].x === c[3].x && c[2].y === c[3].y;
      if (straight) points.push(c[3]);
      else for (let i = 1; i <= steps; i++) points.push(cubicPoint(c, i / steps));
    }
    return { points, closed };
  });
}

function fitCubics(points: readonly Point[], t1: Point, t2: Point, error: number): Cubic[] {
  const first = points[0] as Point;
  const last = points.at(-1) as Point;
  const span = len(sub(last, first));
  if (points.length === 2) {
    return [[first, add(first, t1, span / 3), add(last, t2, span / 3), last]];
  }
  // Chord-length parameters, improved a few times by Newton's method.
  const u = [0];
  for (let i = 1; i < points.length; i++) {
    u.push((u[i - 1] as number) + len(sub(points[i] as Point, points[i - 1] as Point)));
  }
  const total = u.at(-1) || 1;
  for (let i = 0; i < u.length; i++) u[i] = (u[i] as number) / total;
  let worst = 0;
  let split = Math.floor(points.length / 2);
  for (let round = 0; round < 5; round++) {
    let c00 = 0;
    let c01 = 0;
    let c11 = 0;
    let x0 = 0;
    let x1 = 0;
    points.forEach((p, i) => {
      const t = u[i] as number;
      const s = 1 - t;
      const b0 = s * s * s + 3 * s * s * t;
      const b3 = t * t * t + 3 * s * t * t;
      const a1 = { x: t1.x * 3 * s * s * t, y: t1.y * 3 * s * s * t };
      const a2 = { x: t2.x * 3 * s * t * t, y: t2.y * 3 * s * t * t };
      const rest = { x: p.x - first.x * b0 - last.x * b3, y: p.y - first.y * b0 - last.y * b3 };
      c00 += a1.x * a1.x + a1.y * a1.y;
      c01 += a1.x * a2.x + a1.y * a2.y;
      c11 += a2.x * a2.x + a2.y * a2.y;
      x0 += a1.x * rest.x + a1.y * rest.y;
      x1 += a2.x * rest.x + a2.y * rest.y;
    });
    const det = c00 * c11 - c01 * c01;
    let l1 = Math.abs(det) > 1e-12 ? (x0 * c11 - x1 * c01) / det : 0;
    let l2 = Math.abs(det) > 1e-12 ? (c00 * x1 - c01 * x0) / det : 0;
    if (l1 < span * 1e-3 || l2 < span * 1e-3) l1 = l2 = span / 3;
    const curve: Cubic = [first, add(first, t1, l1), add(last, t2, l2), last];
    worst = 0;
    points.forEach((p, i) => {
      const d = len(sub(cubicPoint(curve, u[i] as number), p));
      if (d > worst && i > 0 && i < points.length - 1) {
        worst = d;
        split = i;
      }
    });
    if (worst <= error) return [curve];
    if (worst > error * 6) break;
    points.forEach((p, i) => {
      const t = u[i] as number;
      const [p0, p1, p2, p3] = curve;
      const s = 1 - t;
      const q = sub(cubicPoint(curve, t), p);
      const d1 = {
        x: 3 * (s * s * (p1.x - p0.x) + 2 * s * t * (p2.x - p1.x) + t * t * (p3.x - p2.x)),
        y: 3 * (s * s * (p1.y - p0.y) + 2 * s * t * (p2.y - p1.y) + t * t * (p3.y - p2.y)),
      };
      const d2 = {
        x: 6 * (s * (p2.x - 2 * p1.x + p0.x) + t * (p3.x - 2 * p2.x + p1.x)),
        y: 6 * (s * (p2.y - 2 * p1.y + p0.y) + t * (p3.y - 2 * p2.y + p1.y)),
      };
      const den = d1.x * d1.x + d1.y * d1.y + q.x * d2.x + q.y * d2.y;
      if (Math.abs(den) > 1e-12) {
        u[i] = Math.max(0, Math.min(1, t - (q.x * d1.x + q.y * d1.y) / den));
      }
    });
  }
  const middle = unit(
    sub(points[Math.max(0, split - 1)] as Point, points[split + 1] ?? (last as Point)),
  );
  const back = { x: -middle.x, y: -middle.y };
  return [
    ...fitCubics(points.slice(0, split + 1), t1, middle, error),
    ...fitCubics(points.slice(split), back, t2, error),
  ];
}

/** Drops points closer together than `gap`, keeping both ends. */
const thinned = (points: readonly Point[], gap: number) =>
  points.filter((p, i) => {
    if (i === 0 || i === points.length - 1) return true;
    return len(sub(p, points[i - 1] as Point)) > gap;
  });

/**
 * A drawn line without the shake of the hand. The ends and every turn sharper than `corner`
 * degrees, measured over `reach`, stay where they were drawn.
 */
export function steadied(drawn: readonly Point[], reach: number, corner = 50): Point[] {
  const along = (i: number, step: 1 | -1) => {
    let j = i;
    let travelled = 0;
    while (drawn[j + step] && travelled < reach) {
      travelled += len(sub(drawn[j + step] as Point, drawn[j] as Point));
      j += step;
    }
    return drawn[j] as Point;
  };
  const fixed = drawn.map((p, i) => {
    if (i === 0 || i === drawn.length - 1) return true;
    const u = unit(sub(p, along(i, -1)));
    const v = unit(sub(along(i, 1), p));
    return (Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) * 180) / Math.PI >= corner;
  });
  let line = drawn.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < 2; pass++) {
    line = line.map((p, i) => {
      if (fixed[i]) return p;
      const a = line[i - 1] as Point;
      const b = line[i + 1] as Point;
      return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
    });
  }
  return line;
}

/**
 * A smooth path with few points through a drawn line. `error` is how far it may stray; turns
 * sharper than `corner` degrees stay corners. Used by the pencil and by "Simplify".
 */
export function fitCurve(
  drawn: readonly Point[],
  error: number,
  closed = false,
  corner = 50,
  /** The distance a turn is measured over, so that jitter does not look like a corner. */
  reach = Math.max(error * 2, 1e-6),
): SubPath {
  const points = thinned(drawn, 1e-6);
  if (closed && points.length > 2) {
    const [a, b] = [points[0] as Point, points.at(-1) as Point];
    if (len(sub(a, b)) > 1e-6) points.push({ x: a.x, y: a.y });
  }
  if (points.length < 2) {
    return { anchors: points.map((p) => ({ x: p.x, y: p.y, smooth: false })), closed: false };
  }
  const around = (i: number, step: 1 | -1) => {
    let j = i;
    let travelled = 0;
    while (points[j + step] && travelled < reach) {
      travelled += len(sub(points[j + step] as Point, points[j] as Point));
      j += step;
    }
    return points[j] as Point;
  };
  const turnAt = (i: number) => {
    const p = points[i] as Point;
    const u = unit(sub(p, around(i, -1)));
    const v = unit(sub(around(i, 1), p));
    return (Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) * 180) / Math.PI;
  };
  const breaks = [0];
  for (let i = 1; i < points.length - 1; i++) {
    const turn = turnAt(i);
    if (turn < corner) continue;
    // Only the sharpest spot of one corner counts.
    const last = breaks.at(-1) as number;
    const near = len(sub(points[i] as Point, points[last] as Point)) < reach * 1.5;
    if (last > 0 && near) {
      if (turn > turnAt(last)) breaks[breaks.length - 1] = i;
    } else breaks.push(i);
  }
  breaks.push(points.length - 1);
  const joined =
    closed && len(sub(points[0] as Point, points.at(-1) as Point)) < 1e-6
      ? unit(sub(points[1] as Point, points.at(-2) as Point))
      : null;
  const seam = joined && breaks.length === 2 ? joined : null;
  const curves: Cubic[] = [];
  for (let b = 1; b < breaks.length; b++) {
    const run = points.slice(breaks[b - 1], (breaks[b] as number) + 1);
    if (run.length < 2) continue;
    const tail = run.at(-1) as Point;
    const span = Math.min(run.length - 1, 3);
    const t1 = seam ?? unit(sub(run[span] as Point, run[0] as Point));
    const t2 = seam
      ? { x: -seam.x, y: -seam.y }
      : unit(sub(run[run.length - 1 - span] as Point, tail));
    curves.push(...fitCubics(run, t1, t2, Math.max(error, 1e-6)));
  }
  const segments: Segment[] = [{ type: "M", x: (points[0] as Point).x, y: (points[0] as Point).y }];
  for (const [a, c1, c2, b] of curves) {
    // Straight runs stay straight lines instead of curves that look like them.
    const l = len(sub(b, a)) || 1;
    const off = (p: Point) => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l;
    segments.push(
      off(c1) < error * 0.35 && off(c2) < error * 0.35
        ? { type: "L", x: b.x, y: b.y }
        : { type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: b.x, y: b.y },
    );
  }
  if (closed) segments.push({ type: "Z" });
  return toAnchors(segments)[0] as SubPath;
}

/** Fewer points with nearly the same outline. */
export const simplifyPath = (subpaths: readonly SubPath[], error: number): SubPath[] =>
  subpaths.map((path) => {
    const flat = flattenPath(fromAnchors([path]))[0];
    if (!flat || flat.points.length < 3) return path;
    // A generous error must not make a gentle bend look like a corner.
    const length = flat.points.reduce(
      (sum, p, i) => sum + (i > 0 ? len(sub(p, flat.points[i - 1] as Point)) : 0),
      0,
    );
    const reach = Math.max(Math.min(error * 2, length * 0.01), 1e-6);
    const next = fitCurve(flat.points, error, path.closed, 50, reach);
    return next.anchors.length < path.anchors.length ? next : path;
  });

// ── outlines ─────────────────────────────────────────────────────────────────

export interface StrokeOutline {
  width: number;
  cap?: "butt" | "round" | "square" | undefined;
  join?: "miter" | "round" | "bevel" | undefined;
  taper?: { start: number; end: number } | undefined;
}

const normal = (a: Point, b: Point): Point => {
  const d = unit(sub(b, a));
  return { x: d.y, y: -d.x };
};
export const startNormal = (c: Cubic) => {
  for (const p of [c[1], c[2], c[3]]) if (len(sub(p, c[0])) > 1e-9) return normal(c[0], p);
  return { x: 0, y: 0 };
};
export const endNormal = (c: Cubic) => {
  for (const p of [c[2], c[1], c[0]]) if (len(sub(c[3], p)) > 1e-9) return normal(p, c[3]);
  return { x: 0, y: 0 };
};

export const isStraight = (c: Cubic) => {
  const l = len(sub(c[3], c[0])) || 1;
  const off = (p: Point) =>
    Math.abs((p.x - c[0].x) * (c[3].y - c[0].y) - (p.y - c[0].y) * (c[3].x - c[0].x)) / l;
  return off(c[1]) < 1e-6 && off(c[2]) < 1e-6;
};

/**
 * The area a stroke covers, as path data to be filled with the non-zero rule. This is how tapered
 * lines are drawn, and what "Outline stroke" starts from.
 */
export function strokeOutline(segments: readonly Segment[], stroke: StrokeOutline): Segment[] {
  const out: Segment[] = [];
  const half = stroke.width / 2;
  if (!(half > 0)) return out;
  for (const { curves, closed } of toCubicSubpaths(segments)) {
    const drawn = curves.filter((c) => curveLength(c) > 1e-9);
    if (drawn.length === 0) continue;
    const pieces: Cubic[] = [];
    for (const c of drawn) {
      if (isStraight(c) && !stroke.taper) {
        pieces.push(c);
        continue;
      }
      let rest = c;
      const count = isStraight(c) ? 12 : 8;
      for (let i = count; i > 1; i--) {
        const [head, tail] = splitCubic(rest, 1 / i);
        pieces.push(head);
        rest = tail;
      }
      pieces.push(rest);
    }
    const lengths = pieces.map(curveLength);
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    let travelled = 0;
    const widths = pieces.map((_, i) => {
      const at = (d: number) => {
        if (!stroke.taper) return half;
        const t = d / total;
        const { start, end } = stroke.taper;
        const ease = (k: number) => Math.sin((Math.min(1, k) * Math.PI) / 2);
        return (
          half * (t < 0.5 ? start + (1 - start) * ease(t * 2) : end + (1 - end) * ease(2 - t * 2))
        );
      };
      const from = at(travelled);
      travelled += lengths[i] as number;
      return [from, at(travelled)] as const;
    });
    /** The left side of the line, in drawing order. The right side is the left of the way back. */
    const run = (list: Cubic[], w: (readonly [number, number])[]) => {
      const side: Segment[] = [];
      list.forEach((c, i) => {
        const [w0, w1] = w[i] as readonly [number, number];
        const n0 = startNormal(c);
        const n1 = endNormal(c);
        const p0 = add(c[0], n0, w0);
        const p3 = add(c[3], n1, w1);
        if (isStraight(c)) side.push({ type: "L", x: p3.x, y: p3.y });
        else {
          // Handles shrink or grow with the curve they run beside.
          const k = len(sub(p3, p0)) / (len(sub(c[3], c[0])) || 1);
          const c1 = add(p0, sub(c[1], c[0]), k);
          const c2 = add(p3, sub(c[2], c[3]), k);
          side.push({ type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: p3.x, y: p3.y });
        }
        const next = list[i + 1] ?? (closed ? list[0] : undefined);
        if (!next) return;
        const m = startNormal(next);
        const cross = n1.x * m.y - n1.y * m.x;
        const dot = n1.x * m.x + n1.y * m.y;
        const q = add(c[3], m, w1);
        if (Math.abs(cross) < 1e-4 && dot > 0) return;
        if (cross <= 0) {
          // The inner side goes through the corner; the overlap lies inside the line.
          side.push({ type: "L", x: c[3].x, y: c[3].y }, { type: "L", x: q.x, y: q.y });
          return;
        }
        const join = stroke.join ?? "miter";
        if (join === "round") {
          side.push({
            type: "A",
            rx: w1,
            ry: w1,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: q.x,
            y: q.y,
          });
          return;
        }
        const bisector = unit(add(n1, m));
        const reach = w1 / Math.max(1e-6, bisector.x * n1.x + bisector.y * n1.y);
        if (join === "miter" && reach <= 4 * w1) {
          const tip = add(c[3], bisector, reach);
          side.push({ type: "L", x: tip.x, y: tip.y });
        }
        side.push({ type: "L", x: q.x, y: q.y });
      });
      return side;
    };
    const reversed = [...pieces].reverse().map(([a, b, c, d]): Cubic => [d, c, b, a]);
    const back = [...widths].reverse().map(([a, b]) => [b, a] as const);
    const first = pieces[0] as Cubic;
    const last = pieces.at(-1) as Cubic;
    const w0 = (widths[0] as readonly [number, number])[0];
    const w1 = (widths.at(-1) as readonly [number, number])[1];
    const start = add(first[0], startNormal(first), w0);
    if (closed) {
      const other = add(last[3], endNormal(last), -w1);
      out.push({ type: "M", ...start }, ...run(pieces, widths), { type: "Z" });
      out.push({ type: "M", ...other }, ...run(reversed, back), { type: "Z" });
      continue;
    }
    const cap = (at: Point, n: Point, w: number) => {
      const to = add(at, n, -w);
      const ahead = { x: -n.y * w, y: n.x * w };
      if (stroke.cap === "round" && w > 1e-6) {
        out.push({
          type: "A",
          rx: w,
          ry: w,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: to.x,
          y: to.y,
        });
        return;
      }
      if (stroke.cap === "square") {
        const a = add(add(at, n, w), ahead);
        const b = add(to, ahead);
        out.push({ type: "L", ...a }, { type: "L", ...b });
      }
      out.push({ type: "L", ...to });
    };
    out.push({ type: "M", ...start }, ...run(pieces, widths));
    cap(last[3], endNormal(last), w1);
    out.push(...run(reversed, back));
    const n = startNormal(first);
    cap(first[0], { x: -n.x, y: -n.y }, w0);
    out.push({ type: "Z" });
  }
  return out;
}

/** The drawn parts of a dashed line, each as an open piece. */
export function dashSegments(segments: readonly Segment[], dash: readonly number[]): Segment[] {
  const pattern = dash.length % 2 ? [...dash, ...dash] : [...dash];
  const total = pattern.reduce((a, b) => a + b, 0);
  const out: Segment[] = [];
  if (!(total > 0)) return [...segments];
  for (const { curves } of toCubicSubpaths(segments)) {
    let slot = 0;
    let left = pattern[0] as number;
    let open = false;
    for (const curve of curves) {
      let rest = curve;
      let length = curveLength(rest);
      while (length > 1e-6 && out.length < 8000) {
        const step = Math.min(left, length);
        const t = step >= length ? 1 : parameterAt(rest, step);
        const [head, tail] = t >= 1 ? [rest, rest] : splitCubic(rest, t);
        if (slot % 2 === 0 && step > 0) {
          if (!open) out.push({ type: "M", x: head[0].x, y: head[0].y });
          open = true;
          const [, c1, c2, p] = head;
          out.push(
            isStraight(head)
              ? { type: "L", x: p.x, y: p.y }
              : { type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: p.x, y: p.y },
          );
        }
        left -= step;
        length -= step;
        rest = tail;
        if (left <= 1e-9) {
          slot = (slot + 1) % pattern.length;
          left = pattern[slot] as number;
          open = false;
        }
      }
    }
  }
  return out;
}

/** Path data of a tapered line, or null when the node has none. */
export function taperPath(node: VectorNode): string | null {
  if (node.type === "group" || !node.strokeTaper) return null;
  const d = serializePath(
    strokeOutline(shapeSegments(node), {
      width: node.strokeWidth ?? 1,
      cap: node.strokeLinecap ?? "round",
      join: node.strokeLinejoin ?? "round",
      taper: node.strokeTaper,
    }),
  );
  return d || null;
}

function endMark(kind: LineEnd, at: Point, d: Point, width: number, size: number): string {
  const n = { x: -d.y, y: d.x };
  const l = size * width;
  const p = (along: number, across: number) => add(add(at, d, along), n, across);
  const poly = (points: Point[]) =>
    serializePath([
      ...points.map((q, i): Segment => ({ type: i === 0 ? "M" : "L", x: q.x, y: q.y })),
      { type: "Z" },
    ]);
  switch (kind) {
    case "none":
      return "";
    case "triangle": {
      // The tip reaches past the end, so that the line never shows beside it.
      const tip = width * 1.2;
      return poly([p(tip, 0), p(tip - l, l / 2), p(tip - l, -l / 2)]);
    }
    case "arrow": {
      const tip = width * 0.7;
      const arm = l * 0.72;
      const t = width * Math.SQRT1_2;
      return poly([
        p(tip, 0),
        p(tip - arm, arm),
        p(tip - arm - t, arm - t),
        p(tip - 2 * t, 0),
        p(tip - arm - t, -arm + t),
        p(tip - arm, -arm),
      ]);
    }
    case "circle": {
      const r = l * 0.42;
      const a = p(-r, 0);
      const b = p(r, 0);
      const arc = { type: "A", rx: r, ry: r, rotation: 0, largeArc: false, sweep: true } as const;
      return serializePath([
        { type: "M", ...a },
        { ...arc, ...b },
        { ...arc, ...a },
        { type: "Z" },
      ]);
    }
    case "square": {
      const r = l * 0.38;
      return poly([p(-r, -r), p(r, -r), p(r, r), p(-r, r)]);
    }
    case "diamond": {
      const r = l * 0.55;
      return poly([p(-r, 0), p(0, -r), p(r, 0), p(0, r)]);
    }
    case "bar": {
      const t = width / 2;
      return poly([p(-t, -l / 2), p(t, -l / 2), p(t, l / 2), p(-t, l / 2)]);
    }
  }
}

/** The marks at the ends of every open part, as one path to be filled with the line's colour. */
export function lineEndsPath(node: VectorNode): string | null {
  // A brush has no use for arrowheads.
  if (node.type === "group" || node.brush) return null;
  const start = node.strokeStart ?? "none";
  const end = node.strokeEnd ?? "none";
  const width = node.strokeWidth ?? 1;
  if ((start === "none" && end === "none") || width <= 0) return null;
  const size = node.strokeEndSize ?? 4;
  const parts = toCubicSubpaths(shapeSegments(node)).flatMap(({ curves, closed }) => {
    const first = curves[0];
    const last = curves.at(-1);
    if (closed || !first || !last) return [];
    const a = startNormal(first);
    const b = endNormal(last);
    return [
      endMark(start, first[0], { x: a.y, y: -a.x }, width, size),
      endMark(end, last[3], { x: -b.y, y: b.x }, width, size),
    ];
  });
  return parts.join("") || null;
}

/**
 * The largest outline of a drawing as at most `limit` points in percent of its frame, for masks.
 */
export function maskPolygon(
  outlines: readonly (readonly Segment[])[],
  frame: { x: number; y: number; width: number; height: number },
  limit = 64,
): [number, number][] | null {
  const area = (points: readonly Point[]) =>
    Math.abs(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length] as Point;
        return sum + p.x * q.y - q.x * p.y;
      }, 0) / 2,
    );
  const best = outlines
    .flatMap((segments) => flattenPath(segments, 24).map((s) => s.points))
    .sort((a, b) => area(b) - area(a))[0];
  if (!best || area(best) < 1e-6) return null;
  const points = thinned(best, 1e-6);
  if (points.length > 1 && len(sub(points[0] as Point, points.at(-1) as Point)) < 1e-6)
    points.pop();
  // The point that matters least goes first, until few enough are left.
  while (points.length > limit) {
    let least = 0;
    let smallest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < points.length; i++) {
      const a = points[(i - 1 + points.length) % points.length] as Point;
      const c = points[(i + 1) % points.length] as Point;
      const size = area([a, points[i] as Point, c]);
      if (size < smallest) {
        smallest = size;
        least = i;
      }
    }
    points.splice(least, 1);
  }
  const percent = (v: number) => Math.round(Math.max(-100, Math.min(200, v)) * 100) / 100;
  return points.map((p) => [
    percent(((p.x - frame.x) / (frame.width || 1)) * 100),
    percent(((p.y - frame.y) / (frame.height || 1)) * 100),
  ]);
}
