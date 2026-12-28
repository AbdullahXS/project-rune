/** The area covered by a line whose width, or whose pen, changes along the way. */
import type { StrokeProfile, VectorNode } from "@rune/document";
import { cubicPoint, splitCubic } from "./anchors.ts";
import { shapeSegments } from "./geometry.ts";
import type { Point } from "./matrix.ts";
import { type Cubic, type Segment, serializePath, toCubicSubpaths } from "./path.ts";
import {
  curveLength,
  endNormal,
  isStraight,
  parameterAt,
  startNormal,
  taperPath,
} from "./path-tools.ts";
import { EVEN, type Reach, reachAlong, sortedProfile } from "./stroke-profile.ts";

const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const size = (a: Point) => Math.hypot(a.x, a.y);

/** A flat pen: `flat` is its thickness as a share of its width, `angle` in degrees. */
export interface Nib {
  angle: number;
  flat: number;
}
export interface VaryingStroke {
  width: number;
  cap?: "butt" | "round" | "square" | undefined;
  join?: "miter" | "round" | "bevel" | undefined;
  profile?: StrokeProfile | undefined;
  /** Replaces caps and joins with the shape of the pen itself. */
  nib?: Nib | undefined;
  dash?: readonly number[] | undefined;
}

/** A piece of the line and the distances from its start at which it begins and ends. */
interface Piece {
  c: Cubic;
  from: number;
  to: number;
}

const MAX_DASHES = 4000;
const MAX_PIECES = 20000;

/** Straight pieces get handles at their thirds, so that the parameter runs evenly. */
const levelled = (c: Cubic): Cubic => {
  if (!isStraight(c)) return c;
  const way = sub(c[3], c[0]);
  return [c[0], add(c[0], way, 1 / 3), add(c[0], way, 2 / 3), c[3]];
};

/** The outline as pieces that can be measured: every curve with the distance it starts at. */
export function measured(curves: readonly Cubic[]): { pieces: Piece[]; total: number } {
  let total = 0;
  const pieces: Piece[] = [];
  for (const curve of curves) {
    const length = curveLength(curve);
    if (length <= 1e-9) continue;
    pieces.push({ c: levelled(curve), from: total, to: total + length });
    total += length;
  }
  return { pieces, total };
}

export const lengthOf = (segments: readonly Segment[]): number =>
  toCubicSubpaths(segments).reduce((sum, s) => sum + measured(s.curves).total, 0);

function split(piece: Piece, at: number): [Piece, Piece] {
  const t = isStraight(piece.c)
    ? (at - piece.from) / (piece.to - piece.from)
    : parameterAt(piece.c, at - piece.from);
  const [a, b] = splitCubic(piece.c, t);
  return [
    { c: a, from: piece.from, to: at },
    { c: b, from: at, to: piece.to },
  ];
}

/** Cuts pieces at the given distances. `marks` ascend. */
export function cutAt(pieces: readonly Piece[], marks: readonly number[]): Piece[] {
  const out: Piece[] = [];
  let m = 0;
  for (const piece of pieces) {
    let rest = piece;
    while (m < marks.length && (marks[m] as number) <= rest.from + 1e-6) m++;
    while (m < marks.length && (marks[m] as number) < rest.to - 1e-6) {
      const [head, tail] = split(rest, marks[m] as number);
      out.push(head);
      rest = tail;
      m++;
    }
    out.push(rest);
  }
  return out;
}

/** Where a dashed line is drawn, as distances. */
function dashSpans(dash: readonly number[], total: number): [number, number][] {
  const pattern = dash.length % 2 ? [...dash, ...dash] : dash;
  const length = pattern.reduce((a, b) => a + b, 0);
  if (!(length > 0)) return [[0, total]];
  const out: [number, number][] = [];
  let at = 0;
  for (let i = 0; at < total && out.length < MAX_DASHES; i++) {
    const step = pattern[i % pattern.length] as number;
    if (i % 2 === 0) out.push([at, Math.min(total, at + step)]);
    at += step;
  }
  return out;
}

/** The place on the pen's edge that faces a direction, for a pen of half width 1. */
const facing = (nib: Nib | undefined) => {
  if (!nib) return (n: Point) => n;
  const a = (nib.angle * Math.PI) / 180;
  const u = { x: Math.cos(a), y: Math.sin(a) };
  const v = { x: -u.y, y: u.x };
  const b = Math.max(0.01, nib.flat);
  return (n: Point): Point => {
    const [p, q] = [dot(n, u), dot(n, v)];
    const r = Math.hypot(p, b * q) || 1;
    return add({ x: (u.x * p) / r, y: (u.y * p) / r }, v, (b * b * q) / r);
  };
};

/** Path data to be filled with the non-zero rule. */
export function varyingOutline(segments: readonly Segment[], stroke: VaryingStroke): Segment[] {
  const out: Segment[] = [];
  const half = stroke.width / 2;
  if (!(half > 0)) return out;
  const profile = sortedProfile(stroke.profile ?? EVEN);
  const sides = {
    left: reachAlong(profile, "left"),
    right: reachAlong(profile, "right"),
  };
  const { nib } = stroke;
  const edge = facing(nib);
  const arc = (w: number, to: Point): Segment => ({
    type: "A",
    rx: w,
    ry: nib ? w * Math.max(0.01, nib.flat) : w,
    rotation: nib?.angle ?? 0,
    largeArc: false,
    sweep: true,
    x: to.x,
    y: to.y,
  });

  for (const { curves, closed } of toCubicSubpaths(segments)) {
    const { pieces: whole, total } = measured(curves);
    if (whole.length === 0) continue;
    const reach = (side: "left" | "right", at: number): Reach => {
      const r = sides[side](at / total);
      return { w: r.w * half, slope: (r.slope * half) / total };
    };
    const spans = stroke.dash ? dashSpans(stroke.dash, total) : null;
    const marks = [...profile.map((p) => p.at * total), ...(spans ?? []).flat()].sort(
      (a, b) => a - b,
    );
    // Short enough that an offset cubic follows the true edge.
    const fine: Piece[] = [];
    const refine = (piece: Piece, depth: number) => {
      const a = startNormal(piece.c);
      const b = endNormal(piece.c);
      const turned = size(sub(a, b)) > 0.22 || size(sub(edge(a), edge(b))) > 0.3;
      const enough = depth > 12 || fine.length > MAX_PIECES || (depth > 1 && !turned);
      if (isStraight(piece.c) || enough) {
        fine.push(piece);
        return;
      }
      const [head, tail] = split(piece, (piece.from + piece.to) / 2);
      refine(head, depth + 1);
      refine(tail, depth + 1);
    };
    for (const piece of cutAt(whole, marks)) refine(piece, 0);

    /** One side of the line in the order it is walked; the way back runs along the right side. */
    const run = (list: readonly Piece[], side: "left" | "right", loop: boolean): Segment[] => {
      const line: Segment[] = [];
      const way = side === "left" ? 1 : -1;
      list.forEach(({ c, from, to }, i) => {
        const [a, b] = [reach(side, from), reach(side, to)];
        const [n0, n1] = [startNormal(c), endNormal(c)];
        const [o0, o1] = [edge(n0), edge(n1)];
        const p0 = add(c[0], o0, a.w);
        const p3 = add(c[3], o1, b.w);
        const chord = sub(c[3], c[0]);
        const even = (a.w + b.w) / 2;
        // How much longer or shorter the edge is than the line; negative inside a tight bend.
        const k = 1 + (even * dot(sub(o1, o0), chord)) / Math.max(1e-12, dot(chord, chord));
        const [h1, h2] = [sub(c[1], c[0]), sub(c[2], c[3])];
        const c1 = add(add(p0, h1, k), o0, a.slope * way * size(h1));
        const c2 = add(add(p3, h2, k), o1, -b.slope * way * size(h2));
        line.push(
          isStraight([p0, c1, c2, p3])
            ? { type: "L", x: p3.x, y: p3.y }
            : { type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: p3.x, y: p3.y },
        );
        const next = list[i + 1] ?? (loop ? list[0] : undefined);
        if (!next) return;
        const m = startNormal(next.c);
        const cross = n1.x * m.y - n1.y * m.x;
        const along = dot(n1, m);
        if (Math.abs(cross) < 1e-4 && along > 0) return;
        const q = add(c[3], edge(m), b.w);
        if (cross <= 0) {
          line.push({ type: "L", x: c[3].x, y: c[3].y }, { type: "L", x: q.x, y: q.y });
          return;
        }
        const join = nib ? "round" : (stroke.join ?? "miter");
        if (join === "round" && b.w > 1e-6) {
          line.push(arc(b.w, q));
          return;
        }
        const between = add(n1, m);
        const bisector = {
          x: between.x / (size(between) || 1),
          y: between.y / (size(between) || 1),
        };
        const far = b.w / Math.max(1e-6, dot(bisector, n1));
        if (join === "miter" && far <= 4 * b.w) {
          const tip = add(c[3], bisector, far);
          line.push({ type: "L", x: tip.x, y: tip.y });
        }
        line.push({ type: "L", x: q.x, y: q.y });
      });
      return line;
    };
    const backwards = (list: readonly Piece[]): Piece[] =>
      [...list]
        .reverse()
        .map(({ c: [a, b, c, d], from, to }) => ({ c: [d, c, b, a], from: to, to: from }));
    /** The end of the line at `at`, from its left edge to its right one. */
    const cap = (at: Point, n: Point, left: number, right: number): Segment[] => {
      const to = add(at, edge(n), -right);
      const w = (left + right) / 2;
      if ((nib || stroke.cap === "round") && w > 1e-6) return [arc(w, to)];
      if (stroke.cap === "square" && !nib) {
        const ahead = { x: -n.y * w, y: n.x * w };
        return [
          { type: "L", ...add(add(at, n, left), ahead) },
          { type: "L", ...add(to, ahead) },
          { type: "L", ...to },
        ];
      }
      return [{ type: "L", ...to }];
    };
    const open = (list: readonly Piece[]) => {
      const first = list[0];
      const last = list.at(-1);
      if (!first || !last) return;
      const n = startNormal(first.c);
      const m = endNormal(last.c);
      const [l0, r0] = [reach("left", first.from).w, reach("right", first.from).w];
      const [l1, r1] = [reach("left", last.to).w, reach("right", last.to).w];
      out.push(
        { type: "M", ...add(first.c[0], edge(n), l0) },
        ...run(list, "left", false),
        ...cap(last.c[3], m, l1, r1),
        ...run(backwards(list), "right", false),
        ...cap(first.c[0], { x: -n.x, y: -n.y }, r0, l0),
        { type: "Z" },
      );
    };

    if (spans) {
      let i = 0;
      for (const [from, to] of spans) {
        while (i < fine.length && (fine[i] as Piece).to <= from + 1e-6) i++;
        if (to - from > 1e-6) {
          const list: Piece[] = [];
          for (let j = i; j < fine.length && (fine[j] as Piece).from < to - 1e-6; j++) {
            list.push(fine[j] as Piece);
          }
          open(list);
          continue;
        }
        // A dash without length is a dot of the line's cap.
        const near = fine[Math.min(i, fine.length - 1)] as Piece;
        if (!nib && (stroke.cap ?? "butt") === "butt") continue;
        const n = startNormal(near.c);
        const [l, r] = [reach("left", from).w, reach("right", from).w];
        const at = near.c[0];
        out.push(
          { type: "M", ...add(at, edge(n), l) },
          ...cap(at, n, l, r),
          ...cap(at, { x: -n.x, y: -n.y }, r, l),
          { type: "Z" },
        );
      }
    } else if (closed) {
      const first = fine[0] as Piece;
      const last = fine.at(-1) as Piece;
      out.push(
        { type: "M", ...add(first.c[0], edge(startNormal(first.c)), reach("left", 0).w) },
        ...run(fine, "left", true),
        { type: "Z" },
        { type: "M", ...add(last.c[3], edge(endNormal(last.c)), -reach("right", total).w) },
        ...run(backwards(fine), "right", true),
        { type: "Z" },
      );
    } else open(fine);
  }
  return out;
}

/** The line of a shape as path data to be filled, or null when an ordinary stroke says it all. */
export function strokePath(node: VectorNode): string | null {
  if (node.type === "group") return null;
  if (!node.strokeProfile) return taperPath(node);
  return (
    serializePath(
      varyingOutline(shapeSegments(node), {
        width: node.strokeWidth ?? 1,
        cap: node.strokeLinecap ?? "round",
        join: node.strokeLinejoin ?? "round",
        profile: node.strokeProfile,
        dash: node.strokeDash,
      }),
    ) || null
  );
}

export interface StrokeFrame {
  point: Point;
  /** Towards the left side. */
  normal: Point;
  /** Which part of the outline, and the place along it as a share of its length. */
  subpath: number;
  at: number;
}

/** The place at a share of the length of one part of an outline. */
export function frameAt(segments: readonly Segment[], at: number, subpath = 0): StrokeFrame | null {
  const { pieces, total } = measured(toCubicSubpaths(segments)[subpath]?.curves ?? []);
  const distance = Math.max(0, Math.min(1, at)) * total;
  const piece = pieces.find((p) => p.to >= distance - 1e-9) ?? pieces.at(-1);
  if (!piece) return null;
  if (distance <= piece.from + 1e-9) {
    return { point: piece.c[0], normal: startNormal(piece.c), subpath, at };
  }
  if (distance >= piece.to - 1e-9) {
    return { point: piece.c[3], normal: endNormal(piece.c), subpath, at };
  }
  const [head] = split(piece, distance);
  return { point: head.c[3], normal: endNormal(head.c), subpath, at };
}

/** The place on an outline nearest to `p`, and how far beside the line `p` is (left is positive). */
export function placeOn(
  segments: readonly Segment[],
  p: Point,
  only?: number,
): (StrokeFrame & { distance: number; beside: number }) | null {
  let best: { distance: number; subpath: number; at: number } | null = null;
  toCubicSubpaths(segments).forEach(({ curves }, subpath) => {
    if (only !== undefined && only !== subpath) return;
    const { pieces, total } = measured(curves);
    for (const piece of pieces) {
      let from = piece.c[0];
      let travelled = 0;
      for (let i = 1; i <= 32; i++) {
        const to = cubicPoint(piece.c, i / 32);
        const way = sub(to, from);
        const step = size(way);
        const t = step > 0 ? Math.max(0, Math.min(1, dot(sub(p, from), way) / step ** 2)) : 0;
        const distance = size(sub(p, add(from, way, t)));
        if (!best || distance < best.distance) {
          best = { distance, subpath, at: (piece.from + travelled + step * t) / total };
        }
        travelled += step;
        from = to;
      }
    }
  });
  const found = best as { distance: number; subpath: number; at: number } | null;
  if (!found) return null;
  const at = Math.max(0, Math.min(1, found.at));
  const frame = frameAt(segments, at, found.subpath);
  return (
    frame && { ...frame, distance: found.distance, beside: dot(sub(p, frame.point), frame.normal) }
  );
}
