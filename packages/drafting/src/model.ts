/** The shapes of a drawing as exact pieces, and the points other things hold on to. */
import type { DraftAnchor, DraftEntity, Drafting, DraftSide } from "@rune/document";
import {
  type ArcSeg,
  add,
  angleOf,
  areaUnder,
  type Box,
  bulgeOf,
  bulgeSeg,
  crossings,
  deg,
  dist,
  isFull,
  joinBoxes,
  nearFor,
  onCircle,
  type P,
  rad,
  type Seg,
  segAt,
  segBox,
  segEnd,
  segLength,
  segStart,
  sub,
  TAU,
  turn,
} from "./geom.ts";
import { BoxTree } from "./tree.ts";

export type Entities = Drafting["entities"];
export type Of<T extends DraftEntity["type"]> = Extract<DraftEntity, { type: T }>;
/** Shapes with an outline of their own; the rest is written about them. */
export type Shape = Of<"line" | "circle" | "arc" | "polyline">;
export type PolyPoint = Of<"polyline">["points"][number];

const SHAPES = new Set(["line", "circle", "arc", "polyline"]);
export const isShape = (e: DraftEntity | undefined): e is Shape => !!e && SHAPES.has(e.type);
export const isClosed = (e: Shape): boolean =>
  e.type === "circle" || (e.type === "polyline" && e.closed);

/** A whole turn when both ends name the same direction. */
export const arcSeg = (c: P, r: number, from: number, to: number): ArcSeg => ({
  k: "a",
  c,
  r,
  a0: rad(from),
  sweep: turn(rad(to - from)) || TAU,
});

export function segsOf(e: Shape): Seg[] {
  switch (e.type) {
    case "line":
      return [{ k: "l", a: e.a, b: e.b }];
    case "circle":
      return [{ k: "a", c: e.c, r: e.r, a0: 0, sweep: TAU }];
    case "arc":
      return [arcSeg(e.c, e.r, e.from, e.to)];
    case "polyline": {
      const n = e.points.length;
      const out: Seg[] = [];
      for (let i = 0; i < (e.closed ? n : n - 1); i++) {
        const [a, b] = [e.points[i] as PolyPoint, e.points[(i + 1) % n] as PolyPoint];
        out.push(bulgeSeg([a[0], a[1]], [b[0], b[1]], a[2] ?? 0));
      }
      return out;
    }
  }
}

const point = (p: P, bulge: number): PolyPoint =>
  Math.abs(bulge) < 1e-12 ? [p[0], p[1]] : [p[0], p[1], bulge];

/** Points of a polyline through connected pieces. */
export function polyPoints(segs: readonly Seg[], closed: boolean): PolyPoint[] {
  const out = segs.flatMap((s): PolyPoint[] => {
    // A bulge cannot say a whole turn, and is imprecise close to one.
    if (s.k === "a" && Math.abs(s.sweep) > Math.PI * 1.5) {
      const half = Math.tan(s.sweep / 8);
      return [point(segStart(s), half), point(segAt(s, 0.5), half)];
    }
    return [point(segStart(s), bulgeOf(s))];
  });
  const last = segs.at(-1);
  if (!closed && last) out.push(point(segEnd(last), 0));
  return out;
}

const degrees = (radians: number) => {
  const d = deg(turn(radians));
  // 89.99999999999999 is a right angle that went through radians.
  const r = Math.round(d * 1e10) / 1e10;
  return r === 360 ? 0 : r;
};

type Base = Pick<DraftEntity, "id" | "layer">;
/** One piece as a shape of its own. */
export function shapeOf(s: Seg, { id, layer }: Base): Shape {
  if (s.k === "l") return { id, layer, type: "line", a: [...s.a], b: [...s.b] };
  if (isFull(s)) return { id, layer, type: "circle", c: [...s.c], r: s.r };
  const [from, to] = s.sweep > 0 ? [s.a0, s.a0 + s.sweep] : [s.a0 + s.sweep, s.a0];
  return { id, layer, type: "arc", c: [...s.c], r: s.r, from: degrees(from), to: degrees(to) };
}
/** Connected pieces: a line, arc or circle where one says it all, else a polyline. */
export function shapeFrom(segs: readonly Seg[], closed: boolean, base: Base): Shape {
  const only = segs[0];
  if (segs.length === 1 && only && (!closed || (only.k === "a" && isFull(only)))) {
    return shapeOf(only, base);
  }
  const { id, layer } = base;
  return { id, layer, type: "polyline", points: polyPoints(segs, closed), closed };
}

const cache = new WeakMap<DraftEntity, Seg[]>();
/** The same, remembered: entities are never changed in place. */
export function piecesOf(e: DraftEntity | undefined): readonly Seg[] {
  if (!isShape(e)) return [];
  let segs = cache.get(e);
  if (!segs) {
    segs = segsOf(e);
    cache.set(e, segs);
  }
  return segs;
}

export const sideOf = (all: Entities, side: DraftSide): Seg | undefined =>
  piecesOf(Object.hasOwn(all, side.e) ? all[side.e] : undefined)[side.s ?? 0];

export const lengthOf = (e: DraftEntity): number =>
  piecesOf(e).reduce((sum, s) => sum + segLength(s), 0);
/** Of a closed shape; an open one has none. */
export function areaOf(e: DraftEntity): number | null {
  const segs = piecesOf(e);
  const first = segs[0];
  if (!isShape(e) || !first || !isClosed(e)) return null;
  const o = segStart(first);
  return Math.abs(segs.reduce((sum, s) => sum + areaUnder(s, o), 0));
}

/** Where an anchor stands now, or null when what it held on to is gone. */
export function anchorAt(all: Entities, a: DraftAnchor): P | null {
  if ("p" in a) return a.p;
  if ("x" in a) {
    const [s, o] = [sideOf(all, a.x[0]), sideOf(all, a.x[1])];
    if (!s || !o) return null;
    const hits = crossings(s, o, "both").map((h) => h.p);
    const near = a.near;
    if (near) hits.sort((p, q) => dist(p, near) - dist(q, near));
    return hits[0] ?? null;
  }
  const e = Object.hasOwn(all, a.e) ? all[a.e] : undefined;
  if (!isShape(e)) return null;
  const segs = piecesOf(e);
  if ("v" in a) {
    const p = e.type === "polyline" ? e.points[a.v] : undefined;
    return p ? [p[0], p[1]] : null;
  }
  if ("m" in a) return segs[a.m] ? segAt(segs[a.m] as Seg, 0.5) : null;
  const s = segs[0] as Seg;
  if ("q" in a) return s.k === "a" ? onCircle(s.c, s.r, (a.q * Math.PI) / 2) : null;
  if (a.at === "centre") return s.k === "a" ? s.c : null;
  if (a.at === "mid") return segAt(s, 0.5);
  if (a.at === "a") return segStart(s);
  return segEnd(segs.at(-1) as Seg);
}

export interface AnchorPoint {
  a: DraftAnchor;
  p: P;
  kind: "end" | "mid" | "centre" | "quarter";
}
/** Every point of a shape that something can hold on to. */
export function anchorsOf(e: Shape): AnchorPoint[] {
  const out: AnchorPoint[] = [];
  const segs = piecesOf(e);
  if (e.type === "polyline") {
    e.points.forEach((p, v) => void out.push({ a: { e: e.id, v }, p: [p[0], p[1]], kind: "end" }));
    segs.forEach((s, m) => void out.push({ a: { e: e.id, m }, p: segAt(s, 0.5), kind: "mid" }));
    return out;
  }
  const s = segs[0] as Seg;
  if (e.type !== "circle") {
    out.push({ a: { e: e.id, at: "a" }, p: segStart(s), kind: "end" });
    out.push({ a: { e: e.id, at: "b" }, p: segEnd(s), kind: "end" });
    out.push({ a: { e: e.id, at: "mid" }, p: segAt(s, 0.5), kind: "mid" });
  }
  if (s.k === "a") {
    out.push({ a: { e: e.id, at: "centre" }, p: s.c, kind: "centre" });
    for (const q of [0, 1, 2, 3] as const) {
      const p = onCircle(s.c, s.r, (q * Math.PI) / 2);
      if (e.type === "circle" || arcHas(s, p)) out.push({ a: { e: e.id, q }, p, kind: "quarter" });
    }
  }
  return out;
}
const arcHas = (s: ArcSeg, p: P): boolean =>
  turn(angleOf(sub(p, s.c)) - s.a0) <= s.sweep || s.sweep >= TAU;

export const boxOf = (e: DraftEntity): Box | null => joinBoxes(piecesOf(e).map(segBox));

/** The names of the entities an anchor or entity needs. */
export function needs(e: DraftEntity): string[] {
  const of = (a: DraftAnchor): string[] => ("p" in a ? [] : "x" in a ? a.x.map((s) => s.e) : [a.e]);
  switch (e.type) {
    case "dimension":
      return [...of(e.from), ...of(e.to)];
    case "angle":
      return [...of(e.corner), ...of(e.from), ...of(e.to)];
    case "radius":
      return [e.of.e];
    case "leader":
      return of(e.to);
    case "reading":
    case "hatch":
      return e.of;
    default:
      return [];
  }
}

export interface Piece {
  id: string;
  /** Number of the side within its shape. */
  s: number;
  seg: Seg;
}

/** All pieces of the visible shapes, ready to be searched by place. */
export class DraftIndex {
  readonly pieces: Piece[] = [];
  readonly tree: BoxTree;
  constructor(d: Pick<Drafting, "entities" | "layers">) {
    const hidden = new Set(d.layers.filter((l) => l.hidden).map((l) => l.id));
    const boxes: Box[] = [];
    for (const e of Object.values(d.entities)) {
      if (hidden.has(e.layer)) continue;
      piecesOf(e).forEach((seg, s) => {
        this.pieces.push({ id: e.id, s, seg });
        boxes.push(segBox(seg));
      });
    }
    this.tree = new BoxTree(boxes);
  }
  near(box: Box): Piece[] {
    return this.tree.within(box).map((i) => this.pieces[i] as Piece);
  }
}

// ── moving ────────────────────────────────────────────────────────────────────
/** Turn and mirror around `about`, scale, then move. */
export interface Move {
  by?: P;
  about?: P;
  /** Degrees anticlockwise. */
  turn?: number;
  scale?: number;
  /** Mirrored on a line through `about` in this direction, in degrees. */
  mirror?: number;
}

export function mover(m: Move): {
  point(p: P): P;
  angle(degrees: number): number;
  k: number;
  flip: boolean;
} {
  const k = m.scale ?? 1;
  const flip = m.mirror !== undefined;
  const spin = (m.turn ?? 0) + (flip ? 2 * (m.mirror as number) : 0);
  const [cos, sin] = unitAt(spin);
  const o = m.about ?? [0, 0];
  const by = m.by ?? [0, 0];
  const plain = spin === 0 && !flip && k === 1;
  return {
    k,
    flip,
    point: (p) => {
      if (plain) return add(p, by);
      const x = p[0] - o[0];
      const y = flip ? o[1] - p[1] : p[1] - o[1];
      return [o[0] + (x * cos - y * sin) * k + by[0], o[1] + (x * sin + y * cos) * k + by[1]];
    },
    angle: (a) => {
      const d = (((flip ? spin - a : a + spin) % 360) + 360) % 360;
      return Math.round(d * 1e10) / 1e10;
    },
  };
}
const unitAt = (degreesOf: number): P => onCircle([0, 0], 1, rad(((degreesOf % 360) + 360) % 360));

export function movedEntity(e: DraftEntity, m: Move): DraftEntity {
  const t = mover(m);
  const pt = (p: P): [number, number] => [...t.point(p)] as [number, number];
  const free = (a: DraftAnchor): DraftAnchor =>
    "p" in a ? { p: pt(a.p) } : "near" in a && a.near ? { ...a, near: pt(a.near) } : a;
  const swing = (v: P): [number, number] => {
    const [x, y] = sub(t.point(v), t.point([0, 0]));
    return [x, y];
  };
  switch (e.type) {
    case "line":
      return { ...e, a: pt(e.a), b: pt(e.b) };
    case "circle":
      return { ...e, c: pt(e.c), r: e.r * t.k };
    case "arc": {
      const [from, to] = [t.angle(e.from), t.angle(e.to)];
      return {
        ...e,
        c: pt(e.c),
        r: e.r * t.k,
        ...(t.flip ? { from: to, to: from } : { from, to }),
      };
    }
    case "polyline":
      return {
        ...e,
        points: e.points.map((p): PolyPoint => {
          const [x, y] = pt([p[0], p[1]]);
          return p[2] === undefined ? [x, y] : [x, y, t.flip ? -p[2] : p[2]];
        }),
      };
    case "text": {
      // Letters are never drawn mirrored, nor left upside down by a mirror.
      const angle = t.angle(e.angle);
      const over = t.flip && angle > 90 && angle <= 270;
      return { ...e, at: pt(e.at), angle: over ? (angle + 180) % 360 : angle };
    }
    case "dimension":
      return {
        ...e,
        from: free(e.from),
        to: free(e.to),
        off: e.off * t.k * (t.flip ? -1 : 1),
        ...(e.angle !== undefined && { angle: t.angle(e.angle) }),
      };
    case "angle":
      return {
        ...e,
        corner: free(e.corner),
        ...(t.flip
          ? { from: free(e.to), to: free(e.from) }
          : { from: free(e.from), to: free(e.to) }),
        off: e.off * t.k,
      };
    case "radius":
      return { ...e, turn: t.angle(e.turn), off: e.off * t.k };
    case "reading":
      return { ...e, by: swing(e.by), ...(e.seed && { seed: pt(e.seed) }) };
    case "leader":
      return { ...e, to: free(e.to), by: swing(e.by) };
    case "hatch":
      return {
        ...e,
        ...(e.seed && { seed: pt(e.seed) }),
        angle: ((m.turn ?? 0) + (t.flip ? 2 * (m.mirror ?? 0) - e.angle : e.angle)) % 360,
      };
  }
}

/** The far corners of everything drawn. */
/** A copy under a new name that holds on to the copies of what it was about. */
export function renamed(e: DraftEntity, names: ReadonlyMap<string, string>): DraftEntity {
  const to = (id: string) => names.get(id) ?? id;
  const side = (s: DraftSide): DraftSide => ({ ...s, e: to(s.e) });
  const hold = (a: DraftAnchor): DraftAnchor =>
    "p" in a ? a : "x" in a ? { ...a, x: [side(a.x[0]), side(a.x[1])] } : { ...a, e: to(a.e) };
  const id = to(e.id);
  switch (e.type) {
    case "dimension":
      return { ...e, id, from: hold(e.from), to: hold(e.to) };
    case "angle":
      return { ...e, id, corner: hold(e.corner), from: hold(e.from), to: hold(e.to) };
    case "radius":
      return { ...e, id, of: side(e.of) };
    case "leader":
      return { ...e, id, to: hold(e.to) };
    case "reading":
    case "hatch":
      return { ...e, id, of: e.of.map(to) };
    default:
      return { ...e, id };
  }
}

export const extent = (all: Entities): Box | null =>
  joinBoxes(Object.values(all).flatMap((e) => boxOf(e) ?? []));

export const samePoint = (a: P, b: P): boolean => dist(a, b) <= 4 * nearFor(a, b);
