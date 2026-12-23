/** Everything the point editor does to a selection of points. Pure; coordinates are the path's own. */
import type { VectorAsset } from "@rune/document";
import {
  type Anchor,
  type AnchorRef,
  applyMatrix,
  deletePoint,
  invert,
  matrixOf,
  multiply,
  type Point,
  type Rect,
  type SnapLine,
  type SubPath,
  splitCubic,
  transformPoints,
  translation,
} from "@rune/graphics";
import { parentMatrix, withAnchors } from "./model.ts";

/** An anchor or one of its handles. */
export interface PointRef extends AnchorRef {
  side?: "in" | "out";
}
export const samePoint = (a: AnchorRef, b: AnchorRef) =>
  a.subpath === b.subpath && a.anchor === b.anchor;

/** Moves the points by a distance given in artwork coordinates. */
export function movePointsBy(
  asset: VectorAsset,
  id: string,
  subpaths: readonly SubPath[],
  refs: readonly AnchorRef[],
  by: Point,
): VectorAsset {
  const matrix = multiply(parentMatrix(asset, id), matrixOf(asset.nodes[id]?.transform));
  const inverse = invert(matrix);
  if (!inverse) return asset;
  const zero = applyMatrix(inverse, { x: 0, y: 0 });
  const local = applyMatrix(inverse, by);
  return withAnchors(
    asset,
    id,
    transformPoints(subpaths, refs, translation(local.x - zero.x, local.y - zero.y)),
  );
}

export function deletePoints(subpaths: readonly SubPath[], refs: readonly AnchorRef[]): SubPath[] {
  // From the back, so that the remaining positions stay right.
  const order = [...refs].sort((a, b) => b.subpath - a.subpath || b.anchor - a.anchor);
  return order.reduce<SubPath[]>((path, ref) => deletePoint(path, ref), [...subpaths]);
}

/** Moves a handle. `mirror` keeps the other one opposite and equally long, `free` leaves it alone. */
export function dragHandle(
  subpaths: readonly SubPath[],
  ref: Required<PointRef>,
  to: Point,
  mode: "mirror" | "smooth" | "free",
): SubPath[] {
  const next = structuredClone(subpaths as SubPath[]);
  const a = next[ref.subpath]?.anchors[ref.anchor];
  if (!a) return next;
  const other = ref.side === "in" ? "out" : "in";
  a[ref.side] = to;
  const length = Math.hypot(to.x - a.x, to.y - a.y);
  const opposite = a[other];
  if (mode === "free" || !opposite || length < 1e-9) {
    if (mode === "free") a.smooth = false;
    return next;
  }
  const reach = mode === "mirror" ? length : Math.hypot(opposite.x - a.x, opposite.y - a.y);
  a[other] = {
    x: a.x - ((to.x - a.x) / length) * reach,
    y: a.y - ((to.y - a.y) / length) * reach,
  };
  a.smooth = true;
  return next;
}

/** Adds a point anywhere on a side without changing the outline. Returns where it went. */
export function addPointAt(
  subpaths: readonly SubPath[],
  at: { subpath: number; segment: number; t: number },
): { subpaths: SubPath[]; ref: AnchorRef } {
  const next = structuredClone(subpaths as SubPath[]);
  const path = next[at.subpath];
  const from = path?.anchors[at.segment];
  const to = path?.anchors[(at.segment + 1) % (path?.anchors.length ?? 1)];
  const ref = { subpath: at.subpath, anchor: at.segment + 1 };
  if (!path || !from || !to) return { subpaths: next, ref };
  const straight = !from.out && !to.in;
  let fresh: Anchor;
  if (straight) {
    fresh = {
      x: from.x + (to.x - from.x) * at.t,
      y: from.y + (to.y - from.y) * at.t,
      smooth: false,
    };
  } else {
    const [a, b] = splitCubic([from, from.out ?? from, to.in ?? to, to], at.t);
    from.out = a[1];
    to.in = b[2];
    fresh = { x: b[0].x, y: b[0].y, in: a[2], out: b[1], smooth: true };
  }
  path.anchors.splice(at.segment + 1, 0, fresh);
  return { subpaths: next, ref };
}

/** Pulls a point onto the nearest marks of others, each direction on its own. */
export function snapPoint(
  p: Point,
  rects: readonly Rect[],
  points: readonly Point[],
  threshold: number,
): { point: Point; lines: SnapLine[] } {
  const lines: SnapLine[] = [];
  const point = { ...p };
  for (const axis of ["x", "y"] as const) {
    const cross = axis === "x" ? "y" : "x";
    let best: { at: number; from: number; to: number; distance: number } | null = null;
    const offer = (at: number, from: number, to: number) => {
      const distance = Math.abs(at - p[axis]);
      if (distance <= threshold && (!best || distance < best.distance - 1e-9)) {
        best = { at, from, to, distance };
      }
    };
    for (const q of points) offer(q[axis], q[cross], q[cross]);
    for (const r of rects) {
      const start = axis === "x" ? r.x : r.y;
      const size = axis === "x" ? r.width : r.height;
      const from = axis === "x" ? r.y : r.x;
      const to = from + (axis === "x" ? r.height : r.width);
      for (const k of [0, 0.5, 1]) offer(start + size * k, from, to);
    }
    const found = best as { at: number; from: number; to: number } | null;
    if (!found) continue;
    point[axis] = found.at;
    lines.push({
      axis,
      position: found.at,
      from: Math.min(found.from, p[cross]),
      to: Math.max(found.to, p[cross]),
    });
  }
  return { point, lines };
}

/** Keeps the direction from `from` to `to` on steps of 45 degrees. */
export function straighten(from: Point, to: Point): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle =
    (Math.round((Math.atan2(to.y - from.y, to.x - from.x) / Math.PI) * 4) / 4) * Math.PI;
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}
