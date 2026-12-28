/**
 * What each tool does with the points it is given. No screen and no store in here: a tool takes the
 * places clicked so far, where the pointer is and what was typed, and answers with a picture of the
 * result or with the change itself.
 */
import type { DraftAnchor, DraftEntity, Drafting, DraftSide } from "@rune/document";
import {
  add,
  anchorAt,
  areaOf,
  boundaryAt,
  type Change,
  cross,
  crossings,
  cutCorner,
  deg,
  dist,
  dot,
  type Edit,
  extend,
  isClosed,
  isShape,
  left,
  lengthOf,
  mul,
  nearest,
  offsetShape,
  type P,
  piecesOf,
  polar,
  refused,
  type Shape,
  type SnapKind,
  shapeOf,
  sideOf,
  sub,
  trim,
  turn,
  unit,
} from "@rune/drafting";
import type { DraftSession } from "./session.ts";
import type { ToolId } from "./tool-list.ts";

export interface Spot {
  p: P;
  anchor: DraftAnchor;
  side?: DraftSide;
  kind: SnapKind | null;
}
/** Values typed for the next point: millimetres, degrees or words. */
export type Typed = Readonly<Record<string, number | string | undefined>>;

export interface Work {
  spots: Spot[];
  /** What a dimension measures, once it is known. */
  pair?: { from: DraftAnchor; to: DraftAnchor };
  round?: DraftSide;
}
export const IDLE: Work = { spots: [] };

export interface Options {
  /** Layer of new shapes. */
  layer: string;
  measure: "auto" | "level" | "upright" | "aligned";
  corners: "sharp" | "round";
  pattern: Extract<DraftEntity, { type: "hatch" }>["pattern"];
  spacing: number;
  angle: number;
  reading: "area" | "length";
  textHeight: number;
}

export interface Field {
  id: string;
  label: string;
  kind: "length" | "angle" | "words";
  /** Kept for the next use of the tool, such as a radius. */
  keeps?: true;
}
export interface Context {
  session: DraftSession;
  options: Options;
  typed: Typed;
  newId: () => string;
}
export interface Preview {
  show: DraftEntity[];
  hide?: string[];
  why?: string;
}
export type Step =
  { work: Work } | { change: Change; label: string; cut?: boolean; work: Work } | { why: string };

export interface Tool {
  prompt(w: Work): string;
  fields(w: Work): Field[];
  /** Moves the pointer's place to where the typed values put it. */
  place?(w: Work, spot: Spot, typed: Typed): Spot;
  /** Values shown in the fields while nothing is typed. */
  live?(w: Work, spot: Spot): Record<string, number>;
  preview(c: Context, w: Work, spot: Spot): Preview;
  click(c: Context, w: Work, spot: Spot): Step;
  /** Enter, or a double click. */
  finish?(c: Context, w: Work): Step;
  /** Which snaps make sense; all when absent, none for tools that pick shapes. */
  picks?: "shape";
}

const NONE: Preview = { show: [] };
const pt = (p: P): [number, number] => [p[0], p[1]];
const num = (v: Typed[string]): number | undefined => (typeof v === "number" ? v : undefined);
const plain = (p: P): Spot => ({ p, anchor: { p: pt(p) }, kind: null });
const last = (w: Work): Spot => w.spots.at(-1) as Spot;
const X_Y: Field[] = [
  { id: "x", label: "X", kind: "length" },
  { id: "y", label: "Y", kind: "length" },
];
const LENGTH_ANGLE: Field[] = [
  { id: "length", label: "Length", kind: "length" },
  { id: "angle", label: "Angle", kind: "angle" },
];
const starting = (_: Work, spot: Spot, t: Typed): Spot => {
  const [x, y] = [num(t.x), num(t.y)];
  return x === undefined && y === undefined ? spot : plain([x ?? spot.p[0], y ?? spot.p[1]]);
};
const startLive = (spot: Spot) => ({ x: spot.p[0], y: spot.p[1] });

/** By length and angle from the last point; what is not typed comes from the pointer. */
export function byLengthAngle(from: P, spot: Spot, t: Typed): Spot {
  const [length, angle] = [num(t.length), num(t.angle)];
  if (length === undefined && angle === undefined) return spot;
  const v = sub(spot.p, from);
  const d = angle === undefined ? (dist(spot.p, from) > 0 ? unit(v) : ([1, 0] as P)) : polar(angle);
  return plain(add(from, mul(d, length ?? Math.max(0, dot(v, d)))));
}
const lengthAngle = (from: P, to: P) => ({
  length: dist(from, to),
  angle: deg(turn(Math.atan2(to[1] - from[1], to[0] - from[0]))),
});
const drawn = (
  c: Context,
  e: Omit<Shape, "id" | "layer"> | object,
  label: string,
  work: Work = IDLE,
): Step => ({
  change: { set: [{ ...e, id: c.newId(), layer: c.options.layer } as DraftEntity], remove: [] },
  label,
  work,
});
const ghost = (c: Context, e: object): Preview => ({
  show: [{ ...e, id: "e_preview", layer: c.options.layer } as DraftEntity],
});
const tooShort = (a: P, b: P) => dist(a, b) < 1e-6;

const line: Tool = {
  prompt: (w) => (w.spots.length ? "End point" : "Start point"),
  fields: (w) => (w.spots.length ? LENGTH_ANGLE : X_Y),
  place: (w, s, t) => (w.spots.length ? byLengthAngle(last(w).p, s, t) : starting(w, s, t)),
  live: (w, s) => (w.spots.length ? lengthAngle(last(w).p, s.p) : startLive(s)),
  preview: (c, w, s) =>
    w.spots.length ? ghost(c, { type: "line", a: pt(last(w).p), b: pt(s.p) }) : NONE,
  click(c, w, s) {
    if (!w.spots.length) return { work: { spots: [s] } };
    if (tooShort(last(w).p, s.p)) return { why: "The line has no length" };
    // The next line starts where this one ends.
    return drawn(c, { type: "line", a: pt(last(w).p), b: pt(s.p) }, "Draw line", {
      spots: [plain(s.p)],
    });
  },
  finish: () => ({ work: IDLE }),
};

const polyline: Tool = {
  prompt: (w) =>
    w.spots.length === 0
      ? "Start point"
      : w.spots.length > 2
        ? "Next point, Enter to end"
        : "Next point",
  fields: line.fields,
  place: line.place as NonNullable<Tool["place"]>,
  live: line.live as NonNullable<Tool["live"]>,
  preview: (c, w, s) =>
    w.spots.length
      ? ghost(c, { type: "polyline", closed: false, points: [...w.spots, s].map((x) => pt(x.p)) })
      : NONE,
  click(c, w, s) {
    const first = w.spots[0];
    if (!first) return { work: { spots: [s] } };
    if (w.spots.length > 2 && tooShort(first.p, s.p)) {
      return drawn(
        c,
        { type: "polyline", closed: true, points: w.spots.map((x) => pt(x.p)) },
        "Draw outline",
      );
    }
    return tooShort(last(w).p, s.p) ? { work: w } : { work: { spots: [...w.spots, s] } };
  },
  finish(c, w) {
    if (w.spots.length < 2) return { work: IDLE };
    const points = w.spots.map((x) => pt(x.p));
    return points.length === 2
      ? drawn(c, { type: "line", a: points[0], b: points[1] }, "Draw line")
      : drawn(c, { type: "polyline", closed: false, points }, "Draw outline");
  },
};

const rect: Tool = {
  prompt: (w) => (w.spots.length ? "Opposite corner" : "First corner"),
  fields: (w) =>
    w.spots.length
      ? [
          { id: "width", label: "Width", kind: "length" },
          { id: "height", label: "Height", kind: "length" },
        ]
      : X_Y,
  place(w, s, t) {
    if (!w.spots.length) return starting(w, s, t);
    const o = last(w).p;
    const [width, height] = [num(t.width), num(t.height)];
    if (width === undefined && height === undefined) return s;
    const way = (n: number) => (n < 0 ? -1 : 1);
    return plain([
      width === undefined ? s.p[0] : o[0] + width * way(s.p[0] - o[0]),
      height === undefined ? s.p[1] : o[1] + height * way(s.p[1] - o[1]),
    ]);
  },
  live: (w, s) =>
    w.spots.length
      ? { width: Math.abs(s.p[0] - last(w).p[0]), height: Math.abs(s.p[1] - last(w).p[1]) }
      : startLive(s),
  preview: (c, w, s) => (w.spots.length ? ghost(c, box(last(w).p, s.p)) : NONE),
  click(c, w, s) {
    if (!w.spots.length) return { work: { spots: [s] } };
    const o = last(w).p;
    if (Math.abs(o[0] - s.p[0]) < 1e-6 || Math.abs(o[1] - s.p[1]) < 1e-6)
      return { why: "The rectangle has no area" };
    return drawn(c, box(o, s.p), "Draw rectangle");
  },
};
const box = (a: P, b: P) => ({
  type: "polyline",
  closed: true,
  points: [
    [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
    [Math.max(a[0], b[0]), Math.min(a[1], b[1])],
    [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
    [Math.min(a[0], b[0]), Math.max(a[1], b[1])],
  ],
});

const circle: Tool = {
  prompt: (w) => (w.spots.length ? "Radius" : "Centre"),
  fields: (w) =>
    w.spots.length
      ? [
          { id: "radius", label: "Radius", kind: "length" },
          { id: "diameter", label: "Diameter", kind: "length" },
        ]
      : X_Y,
  place(w, s, t) {
    if (!w.spots.length) return starting(w, s, t);
    const across = num(t.diameter);
    const r = num(t.radius) ?? (across === undefined ? undefined : across / 2);
    if (r === undefined) return s;
    const o = last(w).p;
    return plain(add(o, mul(dist(s.p, o) > 0 ? unit(sub(s.p, o)) : [1, 0], Math.abs(r))));
  },
  live: (w, s) =>
    w.spots.length
      ? { radius: dist(last(w).p, s.p), diameter: 2 * dist(last(w).p, s.p) }
      : startLive(s),
  preview: (c, w, s) =>
    w.spots.length ? ghost(c, { type: "circle", c: pt(last(w).p), r: dist(last(w).p, s.p) }) : NONE,
  click(c, w, s) {
    if (!w.spots.length) return { work: { spots: [s] } };
    const r = dist(last(w).p, s.p);
    if (r < 1e-6) return { why: "The circle has no size" };
    return drawn(c, { type: "circle", c: pt(last(w).p), r }, "Draw circle");
  },
};

/** The arc from `a` to `b` through `q`; a straight line when they are in a row. */
export function arcThrough(a: P, b: P, q: P) {
  const [u, v] = [sub(b, a), sub(q, a)];
  const k = 2 * cross(u, v);
  if (Math.abs(k) < 1e-12 * dist(a, b) * dist(a, q)) return null;
  const [uu, vv] = [dot(u, u), dot(v, v)];
  const c: P = [a[0] + (v[1] * uu - u[1] * vv) / k, a[1] + (u[0] * vv - v[0] * uu) / k];
  const at = (p: P) => Math.atan2(p[1] - c[1], p[0] - c[0]);
  const ccw = turn(at(q) - at(a)) <= turn(at(b) - at(a));
  const [from, to] = ccw ? [at(a), at(b)] : [at(b), at(a)];
  const e = shapeOf(
    { k: "a", c, r: dist(a, c), a0: from, sweep: turn(to - from) },
    { id: "e_preview", layer: "l_0" },
  );
  const { id: _, layer: __, ...rest } = e;
  return rest;
}
/** Where the third point has to be for a typed radius, on the pointer's side. */
function arcMiddle(a: P, b: P, r: number, q: P): P | null {
  const half = dist(a, b) / 2;
  if (r < half) return null;
  const m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = left(unit(sub(b, a)));
  const side = dot(sub(q, m), n) >= 0 ? 1 : -1;
  const h = Math.sqrt((r - half) * (r + half));
  const long = Math.abs(dot(sub(q, m), n)) > half;
  return add(m, mul(n, side * (long ? r + h : r - h)));
}
const arc: Tool = {
  prompt: (w) => ["Start point", "End point", "Point on the arc"][w.spots.length] as string,
  fields: (w) =>
    w.spots.length === 2 ? [{ id: "radius", label: "Radius", kind: "length" }] : line.fields(w),
  place(w, s, t) {
    if (w.spots.length < 2) return (line.place as NonNullable<Tool["place"]>)(w, s, t);
    const r = num(t.radius);
    const [a, b] = w.spots.map((x) => x.p) as [P, P];
    const q = r === undefined ? null : arcMiddle(a, b, r, s.p);
    return q ? plain(q) : s;
  },
  live(w, s) {
    if (w.spots.length < 2) return (line.live as NonNullable<Tool["live"]>)(w, s);
    const e = arcThrough(...(w.spots.map((x) => x.p) as [P, P]), s.p) as { r?: number } | null;
    return e?.r ? { radius: e.r } : {};
  },
  preview(c, w, s) {
    const [a, b] = w.spots.map((x) => x.p);
    if (!a) return NONE;
    if (!b) return ghost(c, { type: "line", a: pt(a), b: pt(s.p) });
    return ghost(c, arcThrough(a, b, s.p) ?? { type: "line", a: pt(a), b: pt(b) });
  },
  click(c, w, s) {
    const [a, b] = w.spots.map((x) => x.p);
    if (!a) return { work: { spots: [s] } };
    if (!b)
      return tooShort(a, s.p)
        ? { why: "The arc has no length" }
        : { work: { spots: [...w.spots, s] } };
    const r = num(c.typed.radius);
    if (r !== undefined && r < dist(a, b) / 2)
      return { why: "The radius is too small for these ends" };
    const e = arcThrough(a, b, s.p);
    return e ? drawn(c, e, "Draw arc") : { why: "The three points are in a line" };
  },
};

// ── tools that change shapes ──────────────────────────────────────────────────
const stepOf = (e: Edit, label: string, cut = true, work: Work = IDLE): Step =>
  refused(e) ? e : { change: e, label, cut, work };
const shown = (e: Edit, hide: string[] = []): Preview =>
  refused(e)
    ? { show: [], why: e.why }
    : { show: e.set, hide: [...hide, ...e.remove, ...e.set.map((x) => x.id)] };
const NO_SHAPE = { why: "Click on a line or curve" };

const change = (how: "trim" | "extend"): Tool => {
  const run = (c: Context, s: Spot): Edit => {
    if (!s.side) return NO_SHAPE;
    const all = c.session.stored.entities;
    const { index } = c.session.snapper;
    return how === "trim"
      ? trim(all, index, s.side.e, s.p, c.newId)
      : extend(all, index, s.side.e, s.p);
  };
  return {
    picks: "shape",
    prompt: () => (how === "trim" ? "Part to cut away" : "End to lengthen"),
    fields: () => [],
    preview: (c, _, s) => (s.side ? shown(run(c, s)) : NONE),
    click: (c, _, s) => stepOf(run(c, s), how === "trim" ? "Trim" : "Extend"),
  };
};

const corner = (kind: "fillet" | "chamfer"): Tool => {
  const run = (c: Context, w: Work, s: Spot): Edit => {
    const first = w.spots[0];
    if (!first?.side || !s.side) return NO_SHAPE;
    const how =
      kind === "fillet"
        ? ({ kind, r: num(c.typed.radius) ?? 0 } as const)
        : ({ kind, a: num(c.typed.a) ?? 0, b: num(c.typed.b) ?? num(c.typed.a) ?? 0 } as const);
    if (how.kind === "chamfer" && !(how.a > 0 && how.b > 0))
      return { why: "Type how much to cut off" };
    return cutCorner(
      c.session.stored.entities,
      { ...first.side, at: first.p },
      { ...s.side, at: s.p },
      how,
      c.newId,
    );
  };
  return {
    picks: "shape",
    prompt: (w) => (w.spots.length ? "Second side" : "First side"),
    fields: () =>
      kind === "fillet"
        ? [{ id: "radius", label: "Radius", kind: "length", keeps: true }]
        : [
            { id: "a", label: "First", kind: "length", keeps: true },
            { id: "b", label: "Second", kind: "length", keeps: true },
          ],
    preview: (c, w, s) => (w.spots.length && s.side ? shown(run(c, w, s)) : NONE),
    click(c, w, s) {
      if (!s.side) return NO_SHAPE;
      if (!w.spots.length) return { work: { spots: [s] } };
      return stepOf(run(c, w, s), kind === "fillet" ? "Round corner" : "Bevel corner");
    },
  };
};

const offset: Tool = {
  prompt: (w) => (w.spots.length ? "Side of the copy" : "Shape to copy"),
  fields: () => [{ id: "distance", label: "Distance", kind: "length", keeps: true }],
  live(w, s) {
    const e = w.spots[0];
    const live: Record<string, number> = {};
    if (e?.side) live.distance = dist(e.p, s.p);
    return live;
  },
  preview(c, w, s) {
    const made = offsetBy(c, w, s);
    return made ? { ...shown(made), hide: [] } : NONE;
  },
  click(c, w, s) {
    if (!w.spots.length) return s.side ? { work: { spots: [s] } } : NO_SHAPE;
    const made = offsetBy(c, w, s);
    return made ? stepOf(made, "Offset", false) : NO_SHAPE;
  },
};
function offsetBy(c: Context, w: Work, s: Spot): Edit | null {
  const id = w.spots[0]?.side?.e;
  const e = id && c.session.stored.entities[id];
  if (!e || !isShape(e)) return null;
  const typed = num(c.typed.distance);
  // Without a number the copy runs through the pointer.
  const by = typed ?? Math.min(...piecesOf(e).map((x) => nearest(x, s.p).d));
  return by > 1e-9 ? offsetShape(e, Math.abs(by), s.p, c.newId, c.options.corners) : null;
}

// ── tools that describe ───────────────────────────────────────────────────────
const sideEnds = (d: Drafting, side: DraftSide): { from: DraftAnchor; to: DraftAnchor } | null => {
  const e = d.entities[side.e];
  if (e?.type === "line") return { from: { e: e.id, at: "a" }, to: { e: e.id, at: "b" } };
  if (e?.type !== "polyline") return null;
  const s = side.s ?? 0;
  return { from: { e: e.id, v: s }, to: { e: e.id, v: (s + 1) % e.points.length } };
};
/** Level or upright when the pointer is straight above or beside the two points, else in line. */
export function dimensionFor(
  d: Drafting,
  pair: { from: DraftAnchor; to: DraftAnchor },
  p: P,
  measure: Options["measure"],
) {
  const [a, b] = [anchorAt(d.entities, pair.from), anchorAt(d.entities, pair.to)];
  if (!a || !b || tooShort(a, b)) return null;
  const between = (x: number, m: number, n: number) => x >= Math.min(m, n) && x <= Math.max(m, n);
  const slack = 1e-6 * dist(a, b);
  let angle: number | null = measure === "level" ? 0 : measure === "upright" ? 90 : null;
  if (measure === "auto") {
    const [inX, inY] = [between(p[0], a[0], b[0]), between(p[1], a[1], b[1])];
    if (Math.abs(a[1] - b[1]) < slack || (inX && !inY)) angle = 0;
    else if (Math.abs(a[0] - b[0]) < slack || (inY && !inX)) angle = 90;
  }
  const n = left(angle === null ? unit(sub(b, a)) : polar(angle));
  return {
    type: "dimension",
    ...pair,
    kind: angle === null ? "aligned" : "linear",
    ...(angle !== null && { angle }),
    off: dot(sub(p, a), n),
  };
}
const roundFor = (d: Drafting, side: DraftSide, p: P) => {
  const s = sideOf(d.entities, side);
  if (s?.k !== "a") return null;
  const v = sub(p, s.c);
  return {
    type: "radius",
    of: side,
    across: d.entities[side.e]?.type === "circle",
    turn: Math.round(deg(turn(Math.atan2(v[1], v[0]))) * 100) / 100,
    off: Math.hypot(v[0], v[1]),
  };
};
const dimension: Tool = {
  prompt: (w) =>
    w.pair || w.round
      ? "Place the dimension"
      : w.spots.length
        ? "Second point"
        : "First point, or a side",
  fields: (w) => (w.pair || w.round ? [{ id: "distance", label: "Distance", kind: "length" }] : []),
  preview(c, w, s) {
    const e = made(c, w, s);
    if (e) return ghost(c, e);
    const from = w.spots[0];
    return from ? ghost(c, { type: "line", a: pt(from.p), b: pt(s.p) }) : NONE;
  },
  click(c, w, s) {
    const d = c.session.stored;
    if (w.pair || w.round) {
      const e = made(c, w, s);
      return e ? drawn(c, e, "Add dimension") : { why: "There is nothing to measure" };
    }
    const first = w.spots[0];
    if (!first) {
      if (s.side && s.kind !== "end" && s.kind !== "crossing" && s.kind !== "centre") {
        if (sideOf(d.entities, s.side)?.k === "a") return { work: { spots: [s], round: s.side } };
        const pair = sideEnds(d, s.side);
        if (pair) return { work: { spots: [s], pair } };
      }
      return { work: { spots: [s] } };
    }
    if (tooShort(first.p, s.p)) return { why: "Pick another point" };
    return { work: { spots: [first, s], pair: { from: first.anchor, to: s.anchor } } };
  },
};
function made(c: Context, w: Work, s: Spot): object | null {
  const d = c.session.stored;
  const by = num(c.typed.distance);
  if (w.round) {
    const e = roundFor(d, w.round, s.p);
    return e && by !== undefined ? { ...e, off: Math.abs(by) } : e;
  }
  if (!w.pair) return null;
  const e = dimensionFor(d, w.pair, s.p, c.options.measure);
  return e && by !== undefined ? { ...e, off: Math.abs(by) * (e.off < 0 ? -1 : 1) } : e;
}

function angleFor(d: Drafting, first: Spot, second: Spot, p: P) {
  if (!first.side || !second.side) return null;
  const [s, o] = [sideOf(d.entities, first.side), sideOf(d.entities, second.side)];
  if (s?.k !== "l" || o?.k !== "l") return null;
  const c = crossings(s, o, "both")[0]?.p;
  if (!c) return null;
  const end = (side: DraftSide, seg: { a: P; b: P }, pick: P): DraftAnchor => {
    const ends = sideEnds(d, side) as { from: DraftAnchor; to: DraftAnchor };
    // The end on the side of the corner that was clicked.
    return dot(sub(seg.b, c), sub(pick, c)) > dot(sub(seg.a, c), sub(pick, c))
      ? ends.to
      : ends.from;
  };
  const [a, b] = [end(first.side, s, first.p), end(second.side, o, second.p)];
  const aim = (q: P | null) => (q ? Math.atan2(q[1] - c[1], q[0] - c[0]) : 0);
  const [pa, pb] = [anchorAt(d.entities, a), anchorAt(d.entities, b)];
  const within = turn(aim(p) - aim(pa)) <= turn(aim(pb) - aim(pa));
  return {
    type: "angle",
    corner: { x: [first.side, second.side], near: pt(c) },
    from: within ? a : b,
    to: within ? b : a,
    off: dist(p, c),
  };
}
const angle: Tool = {
  prompt: (w) => ["First side", "Second side", "Place the angle"][w.spots.length] as string,
  fields: () => [],
  preview(c, w, s) {
    const [a, b] = w.spots;
    if (!a) return NONE;
    const e = b && angleFor(c.session.stored, a, b, s.p);
    return e ? ghost(c, e) : NONE;
  },
  click(c, w, s) {
    const [a, b] = w.spots;
    if (a && b) {
      const e = angleFor(c.session.stored, a, b, s.p);
      return e ? drawn(c, e, "Add angle") : { why: "These lines never meet" };
    }
    if (!s.side || sideOf(c.session.stored.entities, s.side)?.k !== "l")
      return { why: "Click on a straight side" };
    if (a && !angleFor(c.session.stored, a, s, s.p)) return { why: "These lines never meet" };
    return { work: { spots: [...w.spots, s] } };
  },
};

const WORDS: Field = { id: "words", label: "Text", kind: "words" };
const leader: Tool = {
  prompt: (w) =>
    w.spots.length === 2
      ? "Text, then Enter"
      : w.spots.length
        ? "Where the text starts"
        : "Point to describe",
  fields: (w) => (w.spots.length === 2 ? [WORDS] : []),
  preview(c, w, s) {
    const [tip, end] = w.spots;
    return tip ? ghost(c, leaderFor(tip, end ?? s, String(c.typed.words ?? ""))) : NONE;
  },
  click(c, w, s) {
    if (w.spots.length === 2) return (leader.finish as NonNullable<Tool["finish"]>)(c, w);
    return { work: { spots: [...w.spots, s] } };
  },
  finish(c, w) {
    const [tip, end] = w.spots;
    if (!tip || !end) return { work: IDLE };
    const words = String(c.typed.words ?? "").trim();
    return words
      ? drawn(c, leaderFor(tip, end, words), "Add leader")
      : { why: "Type the text of the leader" };
  },
};
const leaderFor = (tip: Spot, end: Spot, text: string) => ({
  type: "leader",
  to: tip.anchor,
  by: pt(sub(end.p, tip.p)),
  text: text.slice(0, 500),
});

const text: Tool = {
  prompt: (w) => (w.spots.length ? "Text, then Enter" : "Where the text starts"),
  fields: (w) => (w.spots.length ? [WORDS] : []),
  preview(c, w, s) {
    const words = String(c.typed.words ?? "") || "Text";
    return ghost(c, textFor(c, w.spots[0] ?? s, words));
  },
  click(c, w, s) {
    return w.spots.length
      ? (text.finish as NonNullable<Tool["finish"]>)(c, w)
      : { work: { spots: [s] } };
  },
  finish(c, w) {
    const at = w.spots[0];
    if (!at) return { work: IDLE };
    const words = String(c.typed.words ?? "").trim();
    return words ? drawn(c, textFor(c, at, words), "Add text") : { why: "Type the text" };
  },
};
const textFor = (c: Context, at: Spot, words: string) => ({
  type: "text",
  at: pt(at.p),
  text: words.replaceAll("\\n", "\n").slice(0, 2000),
  height: c.options.textHeight,
  angle: 0,
  align: "left",
});

const NOT_CLOSED = { why: "The lines around this place are not closed" };
const fill: Tool = {
  prompt: () => "Inside of an area",
  fields: () => [],
  preview(c, _, s) {
    const at = boundaryAt(c.session.stored.entities, c.session.walls, s.p);
    return at ? ghost(c, hatchFor(c, at)) : NONE;
  },
  click(c, _, s) {
    const at = boundaryAt(c.session.stored.entities, c.session.walls, s.p);
    return at ? drawn(c, hatchFor(c, at), "Add hatch") : NOT_CLOSED;
  },
};
const hatchFor = (c: Context, { of, seed }: { of: string[]; seed?: P }) => ({
  type: "hatch",
  of,
  ...(seed && { seed: pt(seed) }),
  pattern: c.options.pattern,
  spacing: c.options.spacing,
  angle: c.options.angle,
});

const reading: Tool = {
  prompt: () => "Inside of an area, or a shape",
  fields: () => [],
  preview(c, _, s) {
    const e = readingFor(c, s);
    return e ? ghost(c, e) : NONE;
  },
  click(c, _, s) {
    const e = readingFor(c, s);
    return e ? drawn(c, e, c.options.reading === "area" ? "Add area" : "Add length") : NOT_CLOSED;
  },
};
function readingFor(c: Context, s: Spot): object | null {
  const { stored, walls } = c.session;
  const kind = c.options.reading;
  const e = s.side && stored.entities[s.side.e];
  if (e && isShape(e) && (kind === "length" || isClosed(e))) {
    if (kind === "area" ? !areaOf(e) : !lengthOf(e)) return null;
    return { type: "reading", kind, of: [e.id], by: [0, 0] };
  }
  const at = boundaryAt(stored.entities, walls, s.p);
  return (
    at && { type: "reading", kind, of: at.of, ...(at.seed && { seed: pt(at.seed) }), by: [0, 0] }
  );
}

export const DRAW_TOOLS: Record<Exclude<ToolId, "select" | "hand">, Tool> = {
  line,
  polyline,
  rect,
  circle,
  arc,
  trim: change("trim"),
  extend: change("extend"),
  fillet: corner("fillet"),
  chamfer: corner("chamfer"),
  offset,
  dimension,
  angle,
  leader,
  text,
  hatch: fill,
  reading,
};
