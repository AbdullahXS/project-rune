/** Steps between shapes: forms and paint in between, worked out whenever the group is drawn. */
import { isTokenRef, type VectorAsset, type VectorNode } from "@rune/document";
import { cubicPoint, splitCubic } from "./anchors.ts";
import { parseColor, toHex } from "./color.ts";
import { bakeNode } from "./fit.ts";
import { bounds, combinedPath, shapeSegments } from "./geometry.ts";
import { IDENTITY, matrixOf, type Point } from "./matrix.ts";
import { type Cubic, parsePath, type Segment, serializePath, toCubicSubpaths } from "./path.ts";
import { endNormal, isStraight, startNormal } from "./path-tools.ts";
import type { Paint } from "./shapes.ts";
import { frameAt, measured } from "./varying-stroke.ts";

type Group = Extract<VectorNode, { type: "group" }>;
type Leaf = Exclude<VectorNode, { type: "group" }>;
type PathNode = Extract<VectorNode, { type: "path" }>;
type Gradient = NonNullable<VectorNode["fillGradient"]>;

export const MAX_BLEND_SHAPES = 10;
/** Curves drawn by one blend at most; more detailed shapes get fewer steps. */
const MAX_CURVES = 60000;

// ── paint ────────────────────────────────────────────────────────────────────

/**
 * A colour between two others of which one is a brand colour. It only exists while drawing. As a
 * plain token it reads as the nearer one.
 */
export interface MixedPaint {
  token: string;
  mix: { from: Paint; to: Paint; by: number };
}
export const isMixed = (paint: unknown): paint is MixedPaint =>
  typeof paint === "object" && paint !== null && "mix" in paint;

function mixHex(from: string, to: string, by: number): string | null {
  const [a, b] = [parseColor(from), parseColor(to)];
  if (!a || !b) return null;
  const alpha = a.a + (b.a - a.a) * by;
  // As color-mix() does it: a transparent colour adds no tint.
  const part = (x: number, y: number) =>
    alpha > 0 ? (x * a.a * (1 - by) + y * b.a * by) / alpha : 0;
  return toHex({ r: part(a.r, b.r), g: part(a.g, b.g), b: part(a.b, b.b), a: alpha });
}

function mixPaint(a: Paint, b: Paint, by: number): Paint {
  if (JSON.stringify(a) === JSON.stringify(b)) return a;
  const from = a === "none" ? "transparent" : a;
  const to = b === "none" ? "transparent" : b;
  if (typeof from === "string" && typeof to === "string") {
    return (mixHex(from, to, by) as Paint | null) ?? (by < 0.5 ? a : b);
  }
  const [near, far] = by < 0.5 ? [from, to] : [to, from];
  const token = isTokenRef(near) ? near.token : (far as { token: string }).token;
  return { token, mix: { from, to, by } } as Paint;
}

/** The colour itself, once the brand colours in it can be looked up. */
export function mixedColor(
  { mix: { from, to, by } }: MixedPaint,
  resolve?: (token: string) => string | undefined,
): Paint | null {
  const literal = (p: Paint) => (isTokenRef(p) ? resolve?.(p.token) : (p as string));
  const [a, b] = [literal(from), literal(to)];
  return a !== undefined && b !== undefined ? (mixHex(a, b, by) as Paint | null) : null;
}

/** An ordinary paint for a mixed one. Colours that cannot be looked up give the nearer one. */
export function settledPaint(paint: Paint, resolve?: (token: string) => string | undefined): Paint {
  if (!isMixed(paint)) return paint;
  return mixedColor(paint, resolve) ?? (paint.mix.by < 0.5 ? paint.mix.from : paint.mix.to);
}

export const settledGradient = (
  gradient: Gradient,
  resolve?: (token: string) => string | undefined,
): Gradient => ({
  ...gradient,
  stops: gradient.stops.map((stop) => ({
    ...stop,
    color: settledPaint(stop.color, resolve) as typeof stop.color,
  })),
});

const asGradient = (paint: Paint, like: Gradient): Gradient => ({
  ...like,
  stops: like.stops.map((s) => ({ ...s, color: paint === "none" ? "transparent" : paint })),
});

function mixGradient(a: VectorNode, b: VectorNode, by: number): Gradient | undefined {
  const some = a.fillGradient ?? b.fillGradient;
  if (!some) return undefined;
  const from = a.fillGradient ?? (a.fill !== undefined ? asGradient(a.fill, some) : undefined);
  const to = b.fillGradient ?? (b.fill !== undefined ? asGradient(b.fill, some) : undefined);
  const near = by < 0.5 ? from : to;
  if (!from || !to || from.type !== to.type || from.stops.length !== to.stops.length) return near;
  const angle = (g: Gradient) => g.angle ?? 180;
  return {
    type: from.type,
    ...(from.type === "linear" && { angle: angle(from) + (angle(to) - angle(from)) * by }),
    stops: from.stops.map((stop, i) => {
      const other = to.stops[i] as typeof stop;
      return {
        at: stop.at + (other.at - stop.at) * by,
        color: mixPaint(stop.color, other.color, by) as typeof stop.color,
      };
    }),
  };
}

const lineOf = (node: VectorNode) =>
  node.stroke === undefined || node.stroke === "none"
    ? null
    : { paint: node.stroke, width: node.strokeWidth ?? 1 };

function mixLook(a: VectorNode, b: VectorNode, by: number): Partial<VectorNode> {
  const near = by < 0.5 ? a : b;
  const out: Record<string, unknown> = {};
  for (const key of [
    "strokeLinecap",
    "strokeLinejoin",
    "fillRule",
    "strokeDash",
    "strokeStart",
    "strokeEnd",
    "strokeEndSize",
    "strokeTaper",
    "strokeProfile",
    "brush",
  ] as const) {
    if (near[key] !== undefined) out[key] = near[key];
  }
  if (a.fill !== undefined && b.fill !== undefined) out.fill = mixPaint(a.fill, b.fill, by);
  else if (near.fill !== undefined) out.fill = near.fill;
  const gradient = mixGradient(a, b, by);
  if (gradient) out.fillGradient = gradient;
  const [from, to] = [lineOf(a), lineOf(b)];
  if (from || to) {
    // A line only one of them has grows out of nothing.
    const [p, q] = [from?.paint ?? to?.paint, to?.paint ?? from?.paint] as [Paint, Paint];
    out.stroke = mixPaint(p, q, by);
    out.strokeWidth = (from?.width ?? 0) * (1 - by) + (to?.width ?? 0) * by;
  } else if (near.stroke !== undefined) out.stroke = near.stroke;
  const opacity = (a.opacity ?? 1) * (1 - by) + (b.opacity ?? 1) * by;
  if (opacity < 1) out.opacity = opacity;
  return out as Partial<VectorNode>;
}

// ── form ─────────────────────────────────────────────────────────────────────

interface Loop {
  curves: Cubic[];
  closed: boolean;
}
interface Key {
  node: VectorNode;
  centre: Point;
  /** Outlines around the centre. */
  loops: Loop[];
}

const minus = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
const mix = (p: Point, q: Point, by: number): Point => ({
  x: p.x + (q.x - p.x) * by,
  y: p.y + (q.y - p.y) * by,
});
const each = (c: Cubic, fn: (p: Point) => Point): Cubic => [fn(c[0]), fn(c[1]), fn(c[2]), fn(c[3])];

function keyOf(stored: VectorNode, asset: VectorAsset): Key | null {
  if (stored.type === "group" && !stored.combine) return null;
  const leaf = (stored.type === "group" ? combinedPath(stored) : stored) as Leaf;
  const m = matrixOf(leaf.transform);
  const baked = bakeNode(leaf, IDENTITY, true);
  const zoom = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const node = lineOf(baked) ? { ...baked, strokeWidth: (baked.strokeWidth ?? 1) * zoom } : baked;
  const box = bounds(node, asset);
  if (!box) return null;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const loops = toCubicSubpaths(shapeSegments(node))
    .map(({ curves, closed }) => ({
      closed,
      curves: measured(curves).pieces.map((p) => each(p.c, (q) => minus(q, centre))),
    }))
    .filter((l) => l.curves.length > 0);
  return loops.length > 0 ? { node, centre, loops } : null;
}

const area = (curves: readonly Cubic[]) =>
  curves.reduce((sum, c) => {
    const p = c.slice(0, 3) as Point[];
    return p.reduce((s, a, i) => {
      const b = c[i + 1] as Point;
      return s + a.x * b.y - a.y * b.x;
    }, sum);
  }, 0);

/** A stretch of one curve of an outline. */
interface Bit {
  of: number;
  t0: number;
  t1: number;
}

/** Between `t0` and `t1` of a curve. */
const stretch = (c: Cubic, t0: number, t1: number): Cubic => {
  if (t0 >= t1) {
    const p = cubicPoint(c, t0);
    return [p, p, p, p];
  }
  const tail = t0 > 0 ? splitCubic(c, t0)[1] : c;
  return t1 < 1 ? splitCubic(tail, (t1 - t0) / (1 - t0))[0] : tail;
};

/** Cells compared for one pair of outlines: small enough to follow a drag. */
const MAX_CELLS = 1.2e5;
/** How many curves of one outline can meet a single one of the other. */
const MANY = 6;

/** What walking needs to know of an outline: its halved curves, within a box from -1 to 1. */
interface Way {
  bits: Bit[];
  curves: Cubic[];
  lengths: number[];
  /** Which curves are not straight, and which start at a corner. */
  round: boolean[];
  corner: boolean[];
}
function wayOf(curves: readonly Cubic[]): Way {
  const bits = curves.flatMap((_, of): Bit[] => [
    { of, t0: 0, t1: 0.5 },
    { of, t0: 0.5, t1: 1 },
  ]);
  const own = bits.map((p) => stretch(curves[p.of] as Cubic, p.t0, p.t1));
  const box = (axis: "x" | "y") => {
    let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const c of own) {
      low = Math.min(low, c[0][axis], c[3][axis]);
      high = Math.max(high, c[0][axis], c[3][axis]);
    }
    return { middle: (low + high) / 2, half: (high - low) / 2 };
  };
  const [x, y] = [box("x"), box("y")];
  const most = Math.max(x.half, y.half, 1e-9);
  // A wide box and a tall one are the same form; a thin line has no second direction to fill.
  const kx = 1 / (x.half > most * 0.05 ? x.half : most);
  const ky = 1 / (y.half > most * 0.05 ? y.half : most);
  const level = own.map((c) =>
    each(c, (p) => ({ x: (p.x - x.middle) * kx, y: (p.y - y.middle) * ky })),
  );
  return {
    bits,
    round: own.map((c) => !isStraight(c)),
    corner: own.map((c, i) => {
      const [n, m] = [endNormal(own.at(i - 1) as Cubic), startNormal(c)];
      return n.x * m.x + n.y * m.y < 0.9;
    }),
    curves: level,
    lengths: level.map((c) => Math.max(1e-9, Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y))),
  };
}
const turnedBy = <T>(list: readonly T[], by: number): T[] => [
  ...list.slice(by),
  ...list.slice(0, by),
];
const turnWay = (w: Way, by: number): Way => ({
  bits: turnedBy(w.bits, by),
  curves: turnedBy(w.curves, by),
  lengths: turnedBy(w.lengths, by),
  round: turnedBy(w.round, by),
  corner: turnedBy(w.corner, by),
});

/** The cost of one curve meeting `count` curves of the other outline, which share it by length. */
function meeting(one: Way, i: number, other: Way, j: number, count: number): number {
  const c = one.curves[i] as Cubic;
  const all = one.lengths[i] as number;
  if (count === 0) {
    const p =
      j < other.curves.length ? (other.curves[j] as Cubic)[0] : (other.curves[j - 1] as Cubic)[3];
    const off = (q: Point) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    // A rounded corner is at home in a sharp one.
    const own = one.round[i] && other.corner[j % other.curves.length] ? all * 0.1 : all;
    return own + ((off(c[0]) + off(c[3])) * all) / 4;
  }
  let whole = 0;
  for (let k = 0; k < count; k++) whole += other.lengths[j + k] as number;
  let done = 0;
  let from = c[0];
  let cost = 0;
  for (let k = 0; k < count; k++) {
    const d = other.curves[j + k] as Cubic;
    const l = other.lengths[j + k] as number;
    done += l;
    const to = k === count - 1 ? c[3] : cubicPoint(c, done / whole);
    const change = (to.x - from.x - d[3].x + d[0].x) ** 2 + (to.y - from.y - d[3].y + d[0].y) ** 2;
    const apart =
      (from.x - d[0].x) ** 2 + (from.y - d[0].y) ** 2 + (to.x - d[3].x) ** 2 + (to.y - d[3].y) ** 2;
    const both = l + (all * l) / whole;
    // A straight side and a bend are not the same thing.
    const unlike = one.round[i] !== other.round[j + k] ? both : 0;
    cost += change / both + (apart * both) / 4 + unlike;
    from = to;
  }
  return cost;
}

/** One step of the walk: this many curves of either outline. One of the two is 0 or 1. */
type Move = readonly [a: number, b: number];
const MOVES: Move[] = [
  [1, 1],
  [1, 0],
  [0, 1],
  ...Array.from({ length: MANY - 1 }, (_, k): Move => [1, k + 2]),
  ...Array.from({ length: MANY - 1 }, (_, k): Move => [k + 2, 1]),
];

/**
 * The cheapest way to walk two outlines at the same time, after Sederberg and Greenwood (1992):
 * stretching a side and moving it cost, and a side may shrink into a point of the other outline.
 * So a rounded corner turns into a sharp one, where equal shares of the length would cut it off.
 */
function walk(a: Way, b: Way, limit: number): { cost: number; moves: Move[] } | null {
  const [n, m] = [a.curves.length, b.curves.length];
  const width = m + 1;
  const costs = new Float64Array((n + 1) * width).fill(Number.POSITIVE_INFINITY);
  const steps = new Uint8Array((n + 1) * width);
  costs[0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue;
      const at = i * width + j;
      for (let k = 0; k < MOVES.length; k++) {
        const [di, dj] = MOVES[k] as Move;
        if (di > i || dj > j) continue;
        const before = costs[at - di * width - dj] as number;
        // Nothing is cheaper than free: what is dearer already needs no look.
        if (before >= (costs[at] as number) || before >= limit) continue;
        const cost =
          before + (di === 1 ? meeting(a, i - 1, b, j - dj, dj) : meeting(b, j - 1, a, i - di, di));
        if (cost < (costs[at] as number) - 1e-9) {
          costs[at] = cost;
          steps[at] = k;
        }
      }
    }
  }
  const cost = costs[n * width + m] as number;
  if (cost >= limit) return null;
  const moves: Move[] = [];
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const move = MOVES[steps[i * width + j] as number] as Move;
    moves.push(move);
    i -= move[0];
    j -= move[1];
  }
  return { cost, moves: moves.reverse() };
}

interface Pair {
  from: Cubic[];
  to: Cubic[];
  closed: boolean;
}

const pairs = new Map<string, Pair>();
/** Moving or colouring a shape does not change how it meets the other one. */
function match(a: Loop, b: Loop): Pair {
  const say = (l: Loop) =>
    l.closed + l.curves.map((c) => c.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`)).join();
  const key = `${say(a)}|${say(b)}`;
  const known = pairs.get(key);
  if (known) return known;
  const pair = matched(a, b);
  if (pairs.size >= 24) pairs.delete(pairs.keys().next().value as string);
  pairs.set(key, pair);
  return pair;
}

/** Two outlines written with the same number of curves, each beside its counterpart. */
function matched(a: Loop, b: Loop): Pair {
  const closed = a.closed && b.closed;
  let other = b.curves;
  if (closed && area(a.curves) * area(b.curves) < 0) {
    other = other.map((c): Cubic => [c[3], c[2], c[1], c[0]]).reverse();
  }
  const [wayA, wayB] = [wayOf(a.curves), wayOf(other)];
  const [n, m] = [wayA.curves.length, wayB.curves.length];
  let best: { cost: number; moves: Move[] } | null = null;
  let shift = 0;
  if (n * m <= MAX_CELLS) {
    let starts = [0];
    if (closed) {
      // The places nearest to the start of the other are tried first, and only as many as is quick.
      const p = (wayA.curves[0] as Cubic)[0];
      starts = wayB.curves
        .map((c, s) => ({ s, off: Math.hypot(c[0].x - p.x, c[0].y - p.y) }))
        .sort((q, r) => q.off - r.off || q.s - r.s)
        .slice(0, Math.max(1, Math.min(n * m < 4000 ? m : 6, Math.floor(MAX_CELLS / (n * m)))))
        .map((q) => q.s);
    }
    for (const s of starts) {
      const found = walk(
        wayA,
        turnWay(wayB, s),
        best ? best.cost - 1e-6 : Number.POSITIVE_INFINITY,
      );
      if (found) {
        best = found;
        shift = s;
      }
    }
  }
  const most = Math.max(n, m);
  const share = (k: number, count: number) =>
    Math.floor(((k + 1) * count) / most) - Math.floor((k * count) / most);
  // Far too detailed to compare: both are walked evenly.
  const moves =
    best?.moves ?? Array.from({ length: most }, (_, k): Move => [share(k, n), share(k, m)]);

  const bitsB = turnWay(wayB, shift).bits;
  const out: { a: Bit; b: Bit }[] = [];
  const still = (bits: readonly Bit[], at: number): Bit => {
    const bit = bits[at];
    if (bit) return { ...bit, t1: bit.t0 };
    const last = bits[at - 1] as Bit;
    return { ...last, t0: last.t1 };
  };
  /** Halves that met halves, or thirds thirds, are one curve again; so are two rests in one place. */
  const joins = (curves: readonly Cubic[], u: Bit, v: Bit) => {
    if (u.t0 !== u.t1 || v.t0 !== v.t1) return u.of === v.of && Math.abs(u.t1 - v.t0) < 1e-9;
    const way = minus(
      cubicPoint(curves[u.of] as Cubic, u.t0),
      cubicPoint(curves[v.of] as Cubic, v.t0),
    );
    return Math.hypot(way.x, way.y) < 1e-6;
  };
  const fits = (last: { a: Bit; b: Bit }, p: Bit, q: Bit) =>
    Math.abs((last.a.t1 - last.a.t0) * (q.t1 - q.t0) - (last.b.t1 - last.b.t0) * (p.t1 - p.t0)) <
      1e-9 &&
    joins(a.curves, last.a, p) &&
    joins(other, last.b, q);
  const add = (p: Bit, q: Bit) => {
    const last = out.at(-1);
    if (last && fits(last, p, q)) {
      if (last.a.t0 !== last.a.t1) last.a.t1 = p.t1;
      if (last.b.t0 !== last.b.t1) last.b.t1 = q.t1;
    } else out.push({ a: { ...p }, b: { ...q } });
  };
  /** One stretch shared out among several of the other outline. */
  const shared = (one: Bit, lengths: number[], put: (part: Bit, k: number) => void) => {
    const whole = lengths.reduce((x, y) => x + y, 0);
    let done = 0;
    lengths.forEach((l, k) => {
      const t0 = one.t0 + ((one.t1 - one.t0) * done) / whole;
      done += l;
      const last = k === lengths.length - 1;
      put({ of: one.of, t0, t1: last ? one.t1 : one.t0 + ((one.t1 - one.t0) * done) / whole }, k);
    });
  };
  const lengthsB = turnedBy(wayB.lengths, shift);
  let [i, j] = [0, 0];
  for (const [di, dj] of moves) {
    if (dj === 0) add(wayA.bits[i] as Bit, still(bitsB, j));
    else if (di === 0) add(still(wayA.bits, i), bitsB[j] as Bit);
    else if (di === 1) {
      const from = j;
      shared(wayA.bits[i] as Bit, lengthsB.slice(j, j + dj), (part, k) =>
        add(part, bitsB[from + k] as Bit),
      );
    } else {
      const from = i;
      shared(bitsB[j] as Bit, wayA.lengths.slice(i, i + di), (part, k) =>
        add(wayA.bits[from + k] as Bit, part),
      );
    }
    i += di;
    j += dj;
  }
  const [first, end] = [out[0], out.at(-1)];
  if (closed && first && end && first !== end && fits(end, first.a, first.b)) {
    // Begun in the middle of a curve: that curve is one again too.
    out.shift();
    add(first.a, first.b);
  }
  return {
    from: out.map((p) => stretch(a.curves[p.a.of] as Cubic, p.a.t0, p.a.t1)),
    to: out.map((p) => stretch(other[p.b.of] as Cubic, p.b.t0, p.b.t1)),
    closed,
  };
}

/** An outline the other shape does not have closes up to a point. */
function pointLike(loop: Loop): Loop {
  const all = loop.curves.map((c) => c[0]);
  const middle = (axis: "x" | "y") => {
    const v = all.map((p) => p[axis]);
    return (Math.min(...v) + Math.max(...v)) / 2;
  };
  const p = { x: middle("x"), y: middle("y") };
  return { closed: loop.closed, curves: loop.curves.map((): Cubic => [p, p, p, p]) };
}

const level = (c: Cubic) =>
  isStraight(c) ||
  (c[0].x === c[3].x && c[0].y === c[3].y && c[1].x === c[0].x && c[1].y === c[0].y);

function between(a: Key, b: Key): (by: number, centre: Point) => string {
  const both = Array.from({ length: Math.max(a.loops.length, b.loops.length) }, (_, i) => {
    const [p, q] = [a.loops[i], b.loops[i]];
    if (p && q) return match(p, q);
    const only = (p ?? q) as Loop;
    const point = pointLike(only);
    return {
      from: (p ? only : point).curves,
      to: (p ? point : only).curves,
      closed: only.closed,
    };
  });
  return (by, centre) => {
    const out: Segment[] = [];
    for (const { from, to, closed } of both) {
      from.forEach((c, i) => {
        const d = to[i] as Cubic;
        const at = (n: 0 | 1 | 2 | 3) => {
          const p = mix(c[n], d[n], by);
          return { x: p.x + centre.x, y: p.y + centre.y };
        };
        if (i === 0) out.push({ type: "M", ...at(0) });
        const end = at(3);
        if (level(c) && level(d)) out.push({ type: "L", ...end });
        else {
          const [p, q] = [at(1), at(2)];
          out.push({ type: "C", x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...end });
        }
      });
      if (closed) out.push({ type: "Z" });
    }
    return serializePath(out);
  };
}

// ── group ────────────────────────────────────────────────────────────────────

const made = new WeakMap<object, Map<string, VectorNode[]>>();

/**
 * What a group shows, bottom first: its children, with the steps of a blend between them. Steps
 * are not in `asset.nodes`.
 */
export function shownChildren(group: Group, asset: VectorAsset): VectorNode[] {
  const children = group.children.flatMap((id) => asset.nodes[id] ?? []);
  const { blend } = group;
  if (!blend) return children;
  const cache = made.get(asset.nodes) ?? new Map<string, VectorNode[]>();
  made.set(asset.nodes, cache);
  // A group is also drawn without its repeat, so its id says enough: the blend is the same.
  const known = asset.nodes[group.id] && cache.get(group.id);
  if (known) return known;

  const visible = children.filter((c) => !c.hidden).slice(0, MAX_BLEND_SHAPES);
  const keys = visible.map((c) => keyOf(c, asset));
  const spine = blend.spine && visible.length === 2 ? parsePath(blend.spine) : null;
  const [start, end] = spine ? [frameAt(spine, 0), frameAt(spine, 1)] : [null, null];
  const out: VectorNode[] = [];
  visible.forEach((child, i) => {
    out.push(child);
    const [a, b] = [keys[i], keys[i + 1]];
    if (!a || !b) return;
    const form = between(a, b);
    const curves = a.loops.concat(b.loops).reduce((n, l) => n + l.curves.length, 0);
    const steps = Math.min(blend.steps, Math.max(1, Math.floor(MAX_CURVES / curves)));
    for (let n = 1; n <= steps; n++) {
      const by = n / (steps + 1);
      let centre = mix(a.centre, b.centre, by);
      const on = spine && frameAt(spine, by);
      if (on && start && end) {
        // The line runs between the shapes wherever they are moved.
        const off = mix(minus(a.centre, start.point), minus(b.centre, end.point), by);
        centre = { x: on.point.x + off.x, y: on.point.y + off.y };
      }
      out.push({
        ...mixLook(a.node, b.node, by),
        id: `${group.id}_${i}_${n}`,
        type: "path",
        d: form(by, centre),
      } as PathNode);
    }
  });
  if (asset.nodes[group.id]) cache.set(group.id, out);
  return out;
}

/** Where a shape sits for a blend, in the coordinates of its group. Null when it cannot be one. */
export const blendCentre = (asset: VectorAsset, id: string): Point | null => {
  const node = asset.nodes[id];
  return node ? (keyOf(node, asset)?.centre ?? null) : null;
};
