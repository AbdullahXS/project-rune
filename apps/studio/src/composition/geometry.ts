import type { BezierPath, Vec2 } from "@rune/document";
import { apply, invert, type Matrix } from "@rune/motion";

/** Stage geometry: bounds, hit tests, snapping and what each handle does to a transform. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const corners = (b: Box, m: Matrix): Vec2[] => [
  apply(m, [b.x, b.y]),
  apply(m, [b.x + b.width, b.y]),
  apply(m, [b.x + b.width, b.y + b.height]),
  apply(m, [b.x, b.y + b.height]),
];

export function aabb(points: readonly Vec2[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** A flattened layer (scale 0) cannot be picked on the stage; the timeline still can. */
export function contains(box: Box, m: Matrix, point: Vec2): boolean {
  const back = invert(m);
  if (!back) return false;
  const [x, y] = apply(back, point);
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

/** A direction through the matrix, without its offset. */
export const linear = (m: Matrix, [x, y]: Vec2): Vec2 => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];

/** A comp-space movement expressed in the space of the parent; null when that space is flat. */
export function toParent(parent: Matrix, delta: Vec2): Vec2 | null {
  const back = invert(parent);
  return back ? linear(back, delta) : null;
}

const round = (v: number, places = 3) => {
  const k = 10 ** places;
  return Math.round(v * k) / k + 0;
};
export const roundVec = (v: Vec2, places = 3): Vec2 => [round(v[0], places), round(v[1], places)];
export { round };

export interface Placed {
  anchor: Vec2;
  position: Vec2;
  scale: Vec2;
  rotation: number;
}

/**
 * New scale when the handle at layer point `handle` is dragged to `pointer` (comp pixels). Worked
 * out from positions, not ratios, so it also holds from a scale of zero and for mirrored layers.
 */
export function scaleTo(
  start: Placed,
  parent: Matrix,
  handle: Vec2,
  pointer: Vec2,
  options: { uniform?: boolean; axis?: "x" | "y" } = {},
): Vec2 | null {
  const back = invert(parent);
  if (!back) return null;
  const local = apply(back, pointer);
  const r = (-start.rotation * Math.PI) / 180;
  const dx = local[0] - start.position[0];
  const dy = local[1] - start.position[1];
  const q: Vec2 = [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)];
  const h: Vec2 = [handle[0] - start.anchor[0], handle[1] - start.anchor[1]];
  const s = start.scale;
  let next: Vec2 = [
    options.axis !== "y" && Math.abs(h[0]) > 1e-6 ? q[0] / h[0] : s[0],
    options.axis !== "x" && Math.abs(h[1]) > 1e-6 ? q[1] / h[1] : s[1],
  ];
  if (options.uniform) {
    const from: Vec2 = [s[0] * h[0], s[1] * h[1]];
    const size = from[0] ** 2 + from[1] ** 2;
    if (size > 1e-9) {
      const k = (q[0] * from[0] + q[1] * from[1]) / size;
      next = [s[0] * k, s[1] * k];
    } else {
      const both = (next[0] + next[1]) / 2;
      next = [both, both];
    }
  }
  return roundVec(next, 4);
}

/** Rotation after turning the pointer around `centre` from `from` to `to`, counting whole turns. */
export function turned(centre: Vec2, from: Vec2, to: Vec2): number {
  const a = Math.atan2(from[1] - centre[1], from[0] - centre[0]);
  const b = Math.atan2(to[1] - centre[1], to[0] - centre[0]);
  let d = ((b - a) * 180) / Math.PI;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export interface SnapResult {
  delta: Vec2;
  guides: { axis: "x" | "y"; at: number }[];
}

/** Adjusts a movement so the box's edges or centre meet the edges or centres of the targets. */
export function snapMove(
  box: Box,
  delta: Vec2,
  targets: readonly Box[],
  threshold: number,
): SnapResult {
  const out: Vec2 = [delta[0], delta[1]];
  const guides: SnapResult["guides"] = [];
  (["x", "y"] as const).forEach((axis, i) => {
    const size = axis === "x" ? box.width : box.height;
    const own = [0, size / 2, size].map((o) => box[axis] + o + (delta[i] as number));
    let best = threshold;
    let shift = 0;
    let at: number | null = null;
    for (const t of targets) {
      const s = axis === "x" ? t.width : t.height;
      for (const line of [t[axis], t[axis] + s / 2, t[axis] + s]) {
        for (const value of own) {
          const d = line - value;
          if (Math.abs(d) < best) {
            best = Math.abs(d);
            shift = d;
            at = line;
          }
        }
      }
    }
    if (at !== null) {
      out[i] = (delta[i] as number) + shift;
      guides.push({ axis, at });
    }
  });
  return { delta: out, guides };
}

// ── Bézier paths (masks and shape paths) ──────────────────────────────────────

export function rectPath(b: Box): BezierPath {
  return {
    closed: true,
    points: [
      { p: [b.x, b.y] },
      { p: [b.x + b.width, b.y] },
      { p: [b.x + b.width, b.y + b.height] },
      { p: [b.x, b.y + b.height] },
    ],
  };
}

export function ellipsePath(b: Box): BezierPath {
  const [rx, ry] = [b.width / 2, b.height / 2];
  const [cx, cy] = [b.x + rx, b.y + ry];
  const k = 0.5522847498;
  return {
    closed: true,
    points: [
      { p: [cx, cy - ry], i: [-rx * k, 0], o: [rx * k, 0] },
      { p: [cx + rx, cy], i: [0, -ry * k], o: [0, ry * k] },
      { p: [cx, cy + ry], i: [rx * k, 0], o: [-rx * k, 0] },
      { p: [cx - rx, cy], i: [0, ry * k], o: [0, -ry * k] },
    ],
  };
}

/** A corner point gets handles along its neighbours; a smooth one loses them. */
export function toggleSmooth(path: BezierPath, index: number): BezierPath {
  const n = path.points.length;
  const point = path.points[index];
  if (!point) return path;
  const points = [...path.points];
  if (point.i || point.o) points[index] = { p: point.p };
  else {
    const a = (points[(index - 1 + n) % n] ?? point).p;
    const b = (points[(index + 1) % n] ?? point).p;
    const o: Vec2 = roundVec([(b[0] - a[0]) / 6, (b[1] - a[1]) / 6]);
    points[index] = { p: point.p, i: [-o[0] + 0, -o[1] + 0], o };
  }
  return { ...path, points };
}

export function removePoint(path: BezierPath, index: number): BezierPath {
  return path.points.length <= 2
    ? path
    : { ...path, points: path.points.filter((_, i) => i !== index) };
}

/** Splits the segment after `index` at `t` without changing the outline. */
export function splitSegment(path: BezierPath, index: number, t = 0.5): BezierPath {
  const j = (index + 1) % path.points.length;
  const a = path.points[index];
  const b = path.points[j];
  if (!a || !b) return path;
  const add = (p: Vec2, d?: Vec2): Vec2 => (d ? [p[0] + d[0], p[1] + d[1]] : p);
  const sub = (p: Vec2, q: Vec2): Vec2 => roundVec([p[0] - q[0], p[1] - q[1]]);
  const mix = (p: Vec2, q: Vec2): Vec2 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const c1 = add(a.p, a.o);
  const c2 = add(b.p, b.i);
  const ab = mix(a.p, c1);
  const bc = mix(c1, c2);
  const cd = mix(c2, b.p);
  const abc = mix(ab, bc);
  const bcd = mix(bc, cd);
  const mid = roundVec(mix(abc, bcd));
  const straight = !a.o && !b.i;
  const points = [...path.points];
  if (!straight) {
    points[index] = { ...a, o: sub(ab, a.p) };
    points[j] = { ...b, i: sub(cd, b.p) };
  }
  points.splice(
    index + 1,
    0,
    straight ? { p: mid } : { p: mid, i: sub(abc, mid), o: sub(bcd, mid) },
  );
  return { ...path, points };
}
