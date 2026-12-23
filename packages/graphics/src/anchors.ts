import type { Point } from "./matrix.ts";
import { type Arc, arcCenter, type Cubic, type Segment, toCubicSubpaths } from "./path.ts";

/** An editable point. `in`/`out` are absolute handle positions; absent means a straight side. */
export interface Anchor {
  x: number;
  y: number;
  in?: Point | undefined;
  out?: Point | undefined;
  /** When true, moving one handle mirrors the other. */
  smooth: boolean;
  /** Set when the segment arriving at this anchor is an elliptical arc. */
  arc?: Arc | undefined;
}

export interface SubPath {
  anchors: Anchor[];
  closed: boolean;
}

export interface AnchorRef {
  subpath: number;
  anchor: number;
}

const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function isSmooth(a: Anchor): boolean {
  if (!a.in || !a.out) return false;
  const ix = a.x - a.in.x;
  const iy = a.y - a.in.y;
  const ox = a.out.x - a.x;
  const oy = a.out.y - a.y;
  const li = Math.hypot(ix, iy);
  const lo = Math.hypot(ox, oy);
  if (li < 1e-6 || lo < 1e-6) return false;
  return (ix * ox + iy * oy) / (li * lo) > 0.999;
}

/** Path segments -> editable anchors. Quadratics are raised to cubics (same curve). */
export function toAnchors(segments: readonly Segment[]): SubPath[] {
  const out: SubPath[] = [];
  let current: SubPath | null = null;
  for (const s of segments) {
    if (s.type === "M") {
      current = { anchors: [{ x: s.x, y: s.y, smooth: false }], closed: false };
      out.push(current);
      continue;
    }
    if (!current) continue;
    if (s.type === "Z") {
      current.closed = true;
      const first = current.anchors[0] as Anchor;
      const last = current.anchors.at(-1) as Anchor;
      // An explicit segment back to the start is the closing segment itself.
      if (current.anchors.length > 1 && same(first, last)) {
        current.anchors.pop();
        first.in = last.in;
        first.arc = last.arc;
      }
      current = null;
      continue;
    }
    const prev = current.anchors.at(-1) as Anchor;
    const next: Anchor = { x: s.x, y: s.y, smooth: false };
    if (s.type === "C") {
      prev.out = { x: s.x1, y: s.y1 };
      next.in = { x: s.x2, y: s.y2 };
    } else if (s.type === "Q") {
      const control = { x: s.x1, y: s.y1 };
      prev.out = lerp(prev, control, 2 / 3);
      next.in = lerp(next, control, 2 / 3);
    } else if (s.type === "A") {
      next.arc = {
        rx: s.rx,
        ry: s.ry,
        rotation: s.rotation,
        largeArc: s.largeArc,
        sweep: s.sweep,
      };
    }
    current.anchors.push(next);
  }
  for (const sub of out) for (const a of sub.anchors) a.smooth = isSmooth(a);
  return out;
}

function segmentTo(from: Anchor, to: Anchor): Segment {
  if (to.arc) return { type: "A", ...to.arc, x: to.x, y: to.y };
  if (!from.out && !to.in) return { type: "L", x: to.x, y: to.y };
  const c1 = from.out ?? from;
  const c2 = to.in ?? to;
  return { type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: to.x, y: to.y };
}

export function fromAnchors(subpaths: readonly SubPath[]): Segment[] {
  const out: Segment[] = [];
  for (const { anchors, closed } of subpaths) {
    const first = anchors[0];
    if (!first) continue;
    out.push({ type: "M", x: first.x, y: first.y });
    for (let i = 1; i < anchors.length; i++) {
      out.push(segmentTo(anchors[i - 1] as Anchor, anchors[i] as Anchor));
    }
    if (closed) {
      const closing = segmentTo(anchors.at(-1) as Anchor, first);
      if (closing.type !== "L") out.push(closing);
      out.push({ type: "Z" });
    }
  }
  return out;
}

const copy = (subpaths: readonly SubPath[]): SubPath[] =>
  structuredClone(subpaths as SubPath[]) as SubPath[];

const at = (subpaths: SubPath[], ref: AnchorRef): Anchor | undefined =>
  subpaths[ref.subpath]?.anchors[ref.anchor];

/** Move an anchor (with its handles) to `to`. Returns a new value; unknown refs change nothing. */
export function movePoint(subpaths: readonly SubPath[], ref: AnchorRef, to: Point): SubPath[] {
  const out = copy(subpaths);
  const a = at(out, ref);
  if (!a) return out;
  const dx = to.x - a.x;
  const dy = to.y - a.y;
  a.x = to.x;
  a.y = to.y;
  if (a.in) a.in = { x: a.in.x + dx, y: a.in.y + dy };
  if (a.out) a.out = { x: a.out.x + dx, y: a.out.y + dy };
  return out;
}

export function moveHandle(
  subpaths: readonly SubPath[],
  ref: AnchorRef,
  side: "in" | "out",
  to: Point,
): SubPath[] {
  const out = copy(subpaths);
  const a = at(out, ref);
  if (!a) return out;
  a[side] = { x: to.x, y: to.y };
  const other = side === "in" ? "out" : "in";
  const opposite = a[other];
  const length = Math.hypot(to.x - a.x, to.y - a.y);
  if (a.smooth && opposite && length > 1e-9) {
    // Keep the other handle's length and mirror the direction.
    const own = Math.hypot(opposite.x - a.x, opposite.y - a.y);
    a[other] = {
      x: a.x - ((to.x - a.x) / length) * own,
      y: a.y - ((to.y - a.y) / length) * own,
    };
  }
  return out;
}

export function splitCubic(c: Cubic, t: number): [Cubic, Cubic] {
  const [p0, p1, p2, p3] = c;
  const a = lerp(p0, p1, t);
  const b = lerp(p1, p2, t);
  const d = lerp(p2, p3, t);
  const e = lerp(a, b, t);
  const f = lerp(b, d, t);
  const m = lerp(e, f, t);
  return [
    [p0, a, e, m],
    [m, f, d, p3],
  ];
}

/**
 * Add an anchor on segment `segment` (the one leaving `anchors[segment]`) at parameter t.
 * The outline does not change. Returns a new value.
 */
export function insertPoint(
  subpaths: readonly SubPath[],
  subpath: number,
  segment: number,
  t = 0.5,
): SubPath[] {
  const out = copy(subpaths);
  const sub = out[subpath];
  if (!sub) return out;
  const count = sub.anchors.length;
  const last = sub.closed ? count - 1 : count - 2;
  if (segment < 0 || segment > last || !(t > 0 && t < 1)) return out;
  const from = sub.anchors[segment] as Anchor;
  const to = sub.anchors[(segment + 1) % count] as Anchor;
  let added: Anchor;
  if (to.arc) {
    const c = arcCenter(from, to.arc, to);
    if (c) {
      const angle = c.start + c.delta * t;
      const cos = Math.cos(c.phi);
      const sin = Math.sin(c.phi);
      const radii = { ...to.arc, rx: c.rx, ry: c.ry };
      added = {
        x: c.cx + c.rx * Math.cos(angle) * cos - c.ry * Math.sin(angle) * sin,
        y: c.cy + c.rx * Math.cos(angle) * sin + c.ry * Math.sin(angle) * cos,
        smooth: false,
        arc: { ...radii, largeArc: Math.abs(c.delta) * t > Math.PI },
      };
      to.arc = { ...radii, largeArc: Math.abs(c.delta) * (1 - t) > Math.PI };
    } else added = { ...lerp(from, to, t), smooth: false };
  } else if (!from.out && !to.in) {
    added = { ...lerp(from, to, t), smooth: false };
  } else {
    const [left, right] = splitCubic([from, from.out ?? from, to.in ?? to, to], t);
    from.out = left[1];
    to.in = right[2];
    added = { ...left[3], in: left[2], out: right[1], smooth: true };
  }
  sub.anchors.splice(segment + 1, 0, added);
  return out;
}

/** Remove an anchor. A subpath left with fewer than two anchors is removed. */
export function deletePoint(subpaths: readonly SubPath[], ref: AnchorRef): SubPath[] {
  const out = copy(subpaths);
  const sub = out[ref.subpath];
  if (!sub || !sub.anchors[ref.anchor]) return out;
  sub.anchors.splice(ref.anchor, 1);
  // The neighbour's arc described a segment that no longer exists.
  const next = sub.anchors[ref.anchor % Math.max(1, sub.anchors.length)];
  if (next) delete next.arc;
  if (sub.anchors.length < 2) out.splice(ref.subpath, 1);
  return out;
}

/** Corner <-> smooth. A new smooth anchor gets handles along the line between its neighbours. */
export function toggleSmooth(subpaths: readonly SubPath[], ref: AnchorRef): SubPath[] {
  const out = copy(subpaths);
  const sub = out[ref.subpath];
  const a = sub?.anchors[ref.anchor];
  if (!sub || !a) return out;
  if (a.smooth) {
    delete a.in;
    delete a.out;
    a.smooth = false;
    return out;
  }
  const n = sub.anchors.length;
  const prev = sub.anchors[sub.closed ? (ref.anchor - 1 + n) % n : ref.anchor - 1] ?? a;
  const next = sub.anchors[sub.closed ? (ref.anchor + 1) % n : ref.anchor + 1] ?? a;
  const dx = next.x - prev.x;
  const dy = next.y - prev.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-9) return out;
  const inLen = Math.hypot(a.x - prev.x, a.y - prev.y) / 3;
  const outLen = Math.hypot(next.x - a.x, next.y - a.y) / 3;
  if (inLen > 0) a.in = { x: a.x - (dx / length) * inLen, y: a.y - (dy / length) * inLen };
  if (outLen > 0) a.out = { x: a.x + (dx / length) * outLen, y: a.y + (dy / length) * outLen };
  a.smooth = true;
  // Handles replace arcs on both sides of the anchor.
  delete a.arc;
  const following = sub.anchors[(ref.anchor + 1) % n];
  if (following) delete following.arc;
  return out;
}

export function cubicPoint([p0, p1, p2, p3]: Cubic, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Closest spot on the outline, for "click a segment to add a point". */
export function nearestOnPath(
  subpaths: readonly SubPath[],
  point: Point,
): { subpath: number; segment: number; t: number; distance: number } | null {
  let best: { subpath: number; segment: number; t: number; distance: number } | null = null;
  subpaths.forEach((sub, subpath) => {
    const count = sub.anchors.length;
    for (let segment = 0; segment < (sub.closed ? count : count - 1); segment++) {
      const from = sub.anchors[segment] as Anchor;
      const to = sub.anchors[(segment + 1) % count] as Anchor;
      const piece = toCubicSubpaths([{ type: "M", x: from.x, y: from.y }, segmentTo(from, to)])[0];
      if (!piece) continue;
      const parts = piece.curves.length;
      piece.curves.forEach((curve, i) => {
        for (let k = 0; k <= 32; k++) {
          const p = cubicPoint(curve, k / 32);
          const distance = Math.hypot(p.x - point.x, p.y - point.y);
          if (!best || distance < best.distance) {
            // A straight side is walked evenly, which its cubic form is not.
            const u = k / 32;
            const t = !from.out && !to.in && !to.arc ? u * u * (3 - 2 * u) : (i + u) / parts;
            best = { subpath, segment, t, distance };
          }
        }
      });
    }
  });
  return best;
}
