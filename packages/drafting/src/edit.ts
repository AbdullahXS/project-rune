/**
 * Trim, extend, fillet, chamfer, offset, join and break up. Each returns what changes, or a short
 * reason why nothing can; what else holds on to the shapes is settled in `follow.ts`.
 */
import type { DraftEntity, DraftSide } from "@rune/document";
import {
  type ArcSeg,
  add,
  angleOf,
  areaUnder,
  crossings,
  dist,
  dot,
  type Hit,
  inside,
  isFull,
  mul,
  nearest,
  nearFor,
  type P,
  reversed,
  type Seg,
  segAt,
  segBox,
  segEnd,
  segLength,
  segPart,
  segStart,
  segTangent,
  sub,
  TAU,
  turn,
  unit,
} from "./geom.ts";
import {
  type DraftIndex,
  type Entities,
  extent,
  isClosed,
  isShape,
  movedEntity,
  piecesOf,
  polyPoints,
  type Shape,
  shapeFrom,
  shapeOf,
} from "./model.ts";
import { offsetPath, type Path } from "./offset.ts";

export interface Change {
  set: DraftEntity[];
  remove: string[];
}
export type Edit = Change | { why: string };
export type NewId = () => string;
export const refused = (e: Edit): e is { why: string } => "why" in e;

/** Closest side of a shape to where it was clicked. */
function sideAt(segs: readonly Seg[], p: P): { i: number; t: number } {
  let best = { i: 0, t: 0, d: Infinity };
  segs.forEach((s, i) => {
    const n = nearest(s, p);
    if (n.d < best.d) best = { i, t: n.t, d: n.d };
  });
  return best;
}

/** The pieces between two positions along a shape, counted in sides; past the end it goes round. */
function between(segs: readonly Seg[], from: number, to: number): Seg[] {
  const out: Seg[] = [];
  const n = segs.length;
  for (let i = Math.floor(from); i < to; i++) {
    const s = segs[i % n] as Seg;
    const [t0, t1] = [Math.max(0, from - i), Math.min(1, to - i)];
    const part = t0 === 0 && t1 === 1 ? s : segPart(s, t0, t1);
    if (segLength(part) > nearFor(segStart(s))) out.push(part);
  }
  return out;
}

/** Cuts away the part under `at`, up to what crosses the shape on both sides. */
export function trim(all: Entities, index: DraftIndex, id: string, at: P, newId: NewId): Edit {
  const e = all[id];
  if (!isShape(e)) return { why: "Only lines and curves can be trimmed" };
  const segs = piecesOf(e);
  const closed = isClosed(e);
  const n = segs.length;
  const picked = sideAt(segs, at);
  const pick = picked.i + picked.t;
  const cuts: number[] = [];
  segs.forEach((seg, i) => {
    const slack = (4 * nearFor(segStart(seg))) / (segLength(seg) || 1);
    for (const other of index.near(segBox(seg))) {
      const own = other.id === id;
      if (own && other.s === i) continue;
      const beside = own && (Math.abs(other.s - i) === 1 || Math.abs(other.s - i) === n - 1);
      for (const h of crossings(seg, other.seg)) {
        // Neighbours always meet in their corner; that is not a crossing.
        if (beside && (h.t < slack || h.t > 1 - slack)) continue;
        const u = i + Math.max(0, Math.min(1, h.t));
        if (!closed && (u < slack || u > n - slack)) continue;
        cuts.push(closed && u > n - slack ? 0 : u);
      }
    }
  });
  if (cuts.length === 0) return { why: "Nothing crosses this shape" };
  cuts.sort((a, b) => a - b);
  let below = cuts.findLast((c) => c <= pick);
  let above = cuts.find((c) => c > pick);
  const base = { id, layer: e.layer };
  if (closed) {
    const [first, last] = [cuts[0] as number, cuts.at(-1) as number];
    below ??= last - n;
    above ??= first + n;
    if (above - below > n - 1e-9) return { why: "Only one line touches this shape" };
    const rest = between(segs, above >= n ? above - n : above, below + (above >= n ? 0 : n));
    return { set: [shapeFrom(rest, false, base)], remove: [] };
  }
  const parts = [between(segs, 0, below ?? 0), between(segs, above ?? n, n)].filter(
    (p) => p.length > 0,
  );
  return {
    set: parts.map((p, i) => shapeFrom(p, false, i === 0 ? base : { ...base, id: newId() })),
    remove: parts.length === 0 ? [id] : [],
  };
}

/** Positions on a piece as signed numbers, so that "before the start" is negative on arcs too. */
function signed(s: Seg, t: number): number {
  if (s.k === "l") return t;
  const whole = TAU / Math.abs(s.sweep);
  return t > (1 + whole) / 2 ? t - whole : t;
}

/** Lengthens the end nearest to `at` until it meets something. */
export function extend(all: Entities, index: DraftIndex, id: string, at: P): Edit {
  const e = all[id];
  if (!isShape(e)) return { why: "Only lines and curves can be extended" };
  if (isClosed(e)) return { why: "This shape has no open end" };
  const segs = [...piecesOf(e)];
  const picked = sideAt(segs, at);
  const atEnd = picked.i + picked.t > segs.length / 2;
  const k = atEnd ? segs.length - 1 : 0;
  const end = segs[k] as Seg;
  const s = atEnd ? end : reversed(end);
  const slack = (4 * nearFor(segStart(s))) / (segLength(s) || 1);
  let reach = segBox(s);
  if (s.k === "l") {
    // A strip from the end to the edge of the drawing, along the longer direction.
    const box = extent(all);
    if (box) {
      const d = sub(s.b, s.a);
      const far = Math.max(box.x1 - box.x0, box.y1 - box.y0) + dist(s.a, s.b);
      reach = segBox({ k: "l", a: s.b, b: add(s.b, mul(unit(d), far * 1.5)) });
    }
  } else reach = segBox({ ...s, a0: 0, sweep: TAU });
  let best: Hit | null = null;
  for (const other of index.near(reach)) {
    if (other.id === id && other.s === k) continue;
    for (const h of crossings(s, other.seg, "first")) {
      if (h.t > 1 + slack && h.t < (best?.t ?? Infinity)) best = h;
    }
  }
  if (!best) return { why: "There is nothing to extend to" };
  const longer: Seg =
    s.k === "l" ? { k: "l", a: s.a, b: best.p } : { ...s, sweep: s.sweep * best.t };
  segs[k] = atEnd ? longer : reversed(longer);
  return { set: [shapeFrom(segs, false, { id, layer: e.layer })], remove: [] };
}

interface Corner {
  /** The two sides, shortened or lengthened, both leading towards the corner. */
  a: Seg;
  b: Seg;
  /** What goes between them, from `a` to `b`; null for a sharp corner. */
  bridge: Seg | null;
}

/** The part of a side that is kept: from its far end to `t`, leading to the corner. */
const keptTo = (s: Seg, t: number, forward: boolean): Seg =>
  forward ? segPart(s, 0, t) : reversed(segPart(s, t, 1));

function cornerOf(
  s: Seg,
  o: Seg,
  ps: P,
  po: P,
): { t: number; u: number; sf: boolean; of: boolean } | null {
  const hits = crossings(s, o, "both").map((h) => ({ ...h, t: signed(s, h.t), u: signed(o, h.u) }));
  const miss = (h: Hit) =>
    Math.max(0, -h.t, h.t - 1) * segLength(s) + Math.max(0, -h.u, h.u - 1) * segLength(o);
  hits.sort(
    (a, b) => miss(a) - miss(b) || dist(a.p, ps) + dist(a.p, po) - dist(b.p, ps) - dist(b.p, po),
  );
  const hit = hits[0];
  if (!hit) return null;
  const at = (x: Seg, p: P) => signed(x, nearest(x, p).t);
  return { t: hit.t, u: hit.u, sf: at(s, ps) < hit.t, of: at(o, po) < hit.u };
}

/** Rounds the corner of two sides. The parts under `ps` and `po` stay. */
export function filletCorner(s: Seg, o: Seg, r: number, ps: P, po: P): Corner | { why: string } {
  const corner = cornerOf(s, o, ps, po);
  if (!corner) return { why: "These lines never meet" };
  const { t, u, sf, of } = corner;
  if (r <= 0) return { a: keptTo(s, t, sf), b: keptTo(o, u, of), bridge: null };
  const beside = (x: Seg): Seg[] =>
    x.k === "l"
      ? [r, -r].map((d) => {
          const v = segTangent(x, 0);
          const n: P = [-v[1] * d, v[0] * d];
          return { k: "l", a: add(x.a, n), b: add(x.b, n) } as Seg;
        })
      : [x.r + r, x.r - r].filter((q) => q > 0).map((q) => ({ ...x, r: q }));
  let best: { score: number; corner: Corner } | null = null;
  for (const s2 of beside(s)) {
    for (const o2 of beside(o)) {
      for (const { p: c } of crossings(s2, o2, "both")) {
        const [m, n] = [nearest(s, c, true), nearest(o, c, true)];
        const [tm, un] = [signed(s, m.t), signed(o, n.t)];
        const ok = (at: number, cut: number, forward: boolean, length: number) => {
          const slack = nearFor(c) / (length || 1);
          return forward ? at <= cut + slack && at > slack : at >= cut - slack && at < 1 - slack;
        };
        if (!ok(tm, t, sf, segLength(s)) || !ok(un, u, of, segLength(o))) continue;
        const a = keptTo(s, tm, sf);
        const b = keptTo(o, un, of);
        const [a0, a1] = [angleOf(sub(segEnd(a), c)), angleOf(sub(segEnd(b), c))];
        const travel = segTangent(a, 1);
        const outward = sub(segEnd(a), c);
        const ccw = dot([-outward[1], outward[0]], travel) > 0;
        const swing = turn(a1 - a0);
        const bridge: ArcSeg = { k: "a", c, r, a0, sweep: ccw ? swing : swing - TAU };
        const score =
          dist(segEnd(a), ps) + dist(segEnd(b), po) + (Math.abs(bridge.sweep) > Math.PI ? 1e12 : 0);
        if (score < (best?.score ?? Infinity)) best = { score, corner: { a, b, bridge } };
      }
    }
  }
  return best?.corner ?? { why: "The radius is too large for this corner" };
}

/** Cuts the corner off, `da` along the first side and `db` along the second. */
export function chamferCorner(
  s: Seg,
  o: Seg,
  da: number,
  db: number,
  ps: P,
  po: P,
): Corner | { why: string } {
  const corner = cornerOf(s, o, ps, po);
  if (!corner) return { why: "These lines never meet" };
  const { t, u, sf, of } = corner;
  const back = (x: Seg, at: number, forward: boolean, d: number) =>
    at + ((forward ? -1 : 1) * d) / (segLength(x) || 1);
  const [ta, ub] = [back(s, t, sf, da), back(o, u, of, db)];
  if ((sf ? ta <= 0 : ta >= 1) || (of ? ub <= 0 : ub >= 1)) {
    return { why: "The corner is shorter than that" };
  }
  const a = keptTo(s, ta, sf);
  const b = keptTo(o, ub, of);
  return { a, b, bridge: { k: "l", a: segEnd(a), b: segEnd(b) } };
}

export type CornerCut = { kind: "fillet"; r: number } | { kind: "chamfer"; a: number; b: number };
const cut = (c: CornerCut, s: Seg, o: Seg, ps: P, po: P) =>
  c.kind === "fillet" ? filletCorner(s, o, c.r, ps, po) : chamferCorner(s, o, c.a, c.b, ps, po);

/** Rounds or cuts the corner between two picked sides, of one polyline or of two shapes. */
export function cutCorner(
  all: Entities,
  first: DraftSide & { at: P },
  second: DraftSide & { at: P },
  how: CornerCut,
  newId: NewId,
): Edit {
  const [e, f] = [all[first.e], all[second.e]];
  if (!isShape(e) || !isShape(f)) return { why: "Pick two lines or curves" };
  const [i, j] = [first.s ?? 0, second.s ?? 0];
  if (e.id === f.id) {
    if (i === j) return { why: "Pick two different sides" };
    const n = piecesOf(e).length;
    const next = Math.abs(i - j) === 1 ? Math.max(i, j) : 0;
    const beside = Math.abs(i - j) === 1 || (isClosed(e) && Math.abs(i - j) === n - 1);
    if (!beside) return { why: "Pick two sides next to each other" };
    return cutCorners(e, [next], how);
  }
  const [segs, others] = [[...piecesOf(e)], [...piecesOf(f)]];
  const [s, o] = [segs[i] as Seg, others[j] as Seg];
  const result = cut(how, s, o, first.at, second.at);
  if ("why" in result) return result;
  const out: DraftEntity[] = [];
  const put = (shape: Shape, list: Seg[], k: number, kept: Seg): string | null => {
    const old = list[k] as Seg;
    // Whole circles keep their full outline, as everywhere in technical drawing.
    if (old.k === "a" && isFull(old)) return null;
    const startStays = dist(segStart(kept), segStart(old)) <= dist(segStart(kept), segEnd(old));
    if (list.length > 1 && (isClosed(shape) || k !== (startStays ? list.length - 1 : 0))) {
      return "Pick the last side of the outline";
    }
    list[k] = startStays ? kept : reversed(kept);
    out.push(shapeFrom(list, false, shape));
    return null;
  };
  const why = put(e, segs, i, result.a) ?? put(f, others, j, result.b);
  if (why) return { why };
  if (result.bridge) out.push(shapeOf(result.bridge, { id: newId(), layer: e.layer }));
  return { set: out, remove: [] };
}

/** Rounds or cuts corners of one polyline by their numbers; all of them when none are named. */
export function cutCorners(e: Shape, which: readonly number[] | null, how: CornerCut): Edit {
  if (e.type !== "polyline") return { why: "This shape has no corners" };
  const segs = [...piecesOf(e)];
  const n = segs.length;
  const corners = which ?? Array.from({ length: e.points.length }, (_, v) => v);
  const bridges = new Map<number, Seg>();
  let why = "This corner is at an open end";
  for (const v of corners) {
    const before = e.closed ? (v + n - 1) % n : v - 1;
    const [s, o] = [segs[before], segs[v]];
    if (!s || !o || v >= n) continue;
    // Halfway along what is left, so that several corners can share a side.
    const done = cut(how, s, o, segAt(s, 0.5), segAt(o, 0.5));
    if ("why" in done) {
      why = done.why;
      continue;
    }
    segs[before] = done.a;
    segs[v] = reversed(done.b);
    if (done.bridge) bridges.set(v, done.bridge);
  }
  if (bridges.size === 0 && !(how.kind === "fillet" && how.r === 0)) return { why };
  const all = segs.flatMap((s, i) => [...(bridges.has(i) ? [bridges.get(i) as Seg] : []), s]);
  const long = all.filter((s) => segLength(s) > nearFor(segStart(s)));
  return {
    set: [{ ...e, points: polyPoints(long, e.closed) }],
    remove: [],
  };
}

/** A parallel copy `by` millimetres away, on the side where `towards` lies. */
export function offsetShape(
  e: DraftEntity | undefined,
  by: number,
  towards: P,
  newId: NewId,
  corners: "sharp" | "round" = "sharp",
): Edit {
  if (!isShape(e)) return { why: "Only lines and curves can be offset" };
  const start = segStart(piecesOf(e)[0] as Seg);
  if (Math.max(Math.abs(start[0]), Math.abs(start[1])) > 1e5) {
    // Far from zero the last digits are missing, so the work is done around the shape itself.
    const back: P = [-start[0], -start[1]];
    const near = movedEntity(e, { by: back });
    const made = offsetShape(near, by, add(towards, back), newId, corners);
    return refused(made)
      ? made
      : { ...made, set: made.set.map((x) => movedEntity(x, { by: start })) };
  }
  const segs = piecesOf(e);
  const closed = isClosed(e);
  const copy = (d: number) => offsetPath({ segs: [...segs], closed }, d, corners);
  let paths: Path[];
  if (closed) {
    const o = segStart(segs[0] as Seg);
    const round = segs.reduce((sum, s) => sum + areaUnder(s, o), 0) > 0;
    paths = copy(inside(segs, towards) === round ? by : -by);
  } else {
    // At a corner the nearest side alone cannot tell left from right; the closer copy can.
    const away = (list: Path[]) =>
      Math.min(Infinity, ...list.flatMap((l) => l.segs.map((s) => nearest(s, towards).d)));
    const [l, r] = [copy(by), copy(-by)];
    paths = away(l) <= away(r) ? l : r;
  }
  if (paths.length === 0) return { why: "Nothing is left at this distance" };
  return {
    set: paths.map((p) => shapeFrom(p.segs, p.closed, { id: newId(), layer: e.layer })),
    remove: [],
  };
}

/** Lines and curves whose ends meet become one outline; the first keeps its name. */
export function join(all: Entities, ids: readonly string[]): Edit {
  const open = ids.map((id) => all[id]).filter((e): e is Shape => isShape(e) && !isClosed(e));
  if (open.length < 2) return { why: "Pick lines whose ends meet" };
  const left = new Set(open);
  const out: Change = { set: [], remove: [] };
  let joinedAny = false;
  for (const start of open) {
    if (!left.delete(start)) continue;
    let segs = [...piecesOf(start)];
    let more = true;
    let grown = false;
    while (more) {
      more = false;
      for (const e of left) {
        const other = piecesOf(e);
        const [a0, a1] = [segStart(segs[0] as Seg), segEnd(segs.at(-1) as Seg)];
        const [b0, b1] = [segStart(other[0] as Seg), segEnd(other.at(-1) as Seg)];
        const meets = (p: P, q: P) => dist(p, q) <= Math.max(1e-4, nearFor(p) * 10);
        const back = () => [...other].reverse().map(reversed);
        if (meets(a1, b0)) segs = [...segs, ...other];
        else if (meets(a1, b1)) segs = [...segs, ...back()];
        else if (meets(a0, b1)) segs = [...other, ...segs];
        else if (meets(a0, b0)) segs = [...back(), ...segs];
        else continue;
        left.delete(e);
        out.remove.push(e.id);
        more = grown = true;
        break;
      }
    }
    if (!grown) continue;
    joinedAny = true;
    const [a, b] = [segStart(segs[0] as Seg), segEnd(segs.at(-1) as Seg)];
    const closed = segs.length > 1 && dist(a, b) <= Math.max(1e-4, nearFor(a) * 10);
    out.set.push({
      id: start.id,
      layer: start.layer,
      type: "polyline",
      points: polyPoints(segs, closed),
      closed,
    });
  }
  return joinedAny ? out : { why: "The ends of these lines do not meet" };
}

/** A polyline as separate lines and arcs. */
export function breakUp(e: DraftEntity | undefined, newId: NewId): Edit {
  if (e?.type !== "polyline") return { why: "This is one piece already" };
  return {
    set: piecesOf(e).map((s, i) => shapeOf(s, { id: i === 0 ? e.id : newId(), layer: e.layer })),
    remove: [],
  };
}
