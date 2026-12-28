/** Lines drawn with a pen or a motif: everything a brush paints, as filled outlines. */
import type { Brush, Motif, VectorNode } from "@rune/document";
import { cubicPoint, splitCubic } from "./anchors.ts";
import { shapeSegments } from "./geometry.ts";
import { multiply, type Point, rotation, scaling, translation } from "./matrix.ts";
import {
  type Cubic,
  parsePath,
  type Segment,
  serializePath,
  toCubicSubpaths,
  transformSegments,
} from "./path.ts";
import { endNormal, isStraight, parameterAt, startNormal } from "./path-tools.ts";
import { EVEN, reachAlong } from "./stroke-profile.ts";
import { cutAt, measured, varyingOutline } from "./varying-stroke.ts";

/** A filled outline. Without a fill it has the colour of the line. */
export interface BrushPart {
  d: string;
  fill?: Motif["parts"][number]["fill"] | undefined;
  fillGradient?: Motif["parts"][number]["fillGradient"] | undefined;
  fillRule: "nonzero" | "evenodd";
  opacity?: number | undefined;
}

/** Far more than can be told apart; beyond it copies move further apart. */
const MAX_COPIES = 1000;
const MAX_PARTS = 2000;
const MAX_SEGMENTS = 16000;

type Piece = ReturnType<typeof measured>["pieces"][number];
type Bent = Exclude<Brush, { kind: "pen" | "scatter" }>;
type Scatter = Extract<Brush, { kind: "scatter" }>;

/** One part of an outline that can be asked for the place at any distance. */
class Track {
  readonly total: number;
  readonly closed: boolean;
  /** Distances at which the line turns sharply. */
  readonly corners: number[] = [];
  private readonly pieces: Piece[];
  /** Radians turned up to the start of each piece. */
  private readonly turned: number[] = [];

  constructor(curves: readonly Cubic[], closed: boolean) {
    this.closed = closed;
    const { pieces, total } = measured(curves);
    this.total = total;
    const marks = pieces.flatMap((p) =>
      isStraight(p.c) ? [] : [1, 2, 3, 4, 5, 6, 7].map((i) => p.from + ((p.to - p.from) * i) / 8),
    );
    this.pieces = cutAt(pieces, marks);
    let sum = 0;
    this.pieces.forEach((p, i) => {
      this.turned.push(sum);
      const [a, b] = [startNormal(p.c), endNormal(p.c)];
      const between = (m: Point, n: Point) =>
        Math.abs(Math.atan2(m.x * n.y - m.y * n.x, m.x * n.x + m.y * n.y));
      sum += between(a, b);
      const next = this.pieces[i + 1];
      if (next && between(b, startNormal(next.c)) > 0.12) this.corners.push(p.to);
    });
    this.turned.push(sum);
  }

  private indexAt(distance: number): number {
    let low = 0;
    let high = this.pieces.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.pieces[middle] as Piece).to < distance) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  at(distance: number): { point: Point; normal: Point } {
    const d = Math.max(0, Math.min(this.total, distance));
    const piece = this.pieces[this.indexAt(d)] as Piece;
    const t = isStraight(piece.c)
      ? (d - piece.from) / (piece.to - piece.from)
      : parameterAt(piece.c, d - piece.from);
    if (t <= 1e-6) return { point: piece.c[0], normal: startNormal(piece.c) };
    if (t >= 1 - 1e-6) return { point: piece.c[3], normal: endNormal(piece.c) };
    return { point: cubicPoint(piece.c, t), normal: endNormal(splitCubic(piece.c, t)[0]) };
  }

  turnBetween(a: number, b: number): number {
    const [i, j] = [this.indexAt(Math.min(a, b)), this.indexAt(Math.max(a, b))];
    return (this.turned[j + 1] as number) - (this.turned[i] as number);
  }
}

/** Repeatable numbers between 0 and 1. */
function dice(seed: number) {
  let a = (seed * 2654435761 + 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const look = (brush: { tint?: boolean | undefined }, part: Motif["parts"][number]) => ({
  ...(!brush.tint && { fill: part.fill }),
  ...(!brush.tint && part.fillGradient && { fillGradient: part.fillGradient }),
  ...(part.opacity !== undefined && { opacity: part.opacity }),
  fillRule: part.fillRule ?? ("nonzero" as const),
});

function scattered(tracks: Track[], brush: Scatter, width: number, reach: Reach): BrushPart[] {
  const { motif } = brush;
  const scale = width / Math.max(motif.width, motif.height);
  const all = tracks.reduce((sum, t) => sum + t.total, 0);
  const most = Math.min(MAX_COPIES, Math.floor(MAX_PARTS / motif.parts.length));
  const step = Math.max(width * brush.spacing, all / most);
  const parts = motif.parts.map((p) => ({ look: look(brush, p), segments: parsePath(p.d) }));
  const only = parts.length === 1 ? parts[0] : undefined;
  // Copies in one flat colour can share a path; others must stay in the order they are laid down.
  const joined =
    only && only.look.fillRule === "nonzero" && !only.look.fillGradient && !only.look.opacity;
  const out: BrushPart[] = [];
  const random = dice(brush.seed);
  let together = "";
  for (const track of tracks) {
    const whole = track.closed
      ? Math.max(1, Math.round(track.total / step))
      : Math.floor(track.total / step + 1e-6) + 1;
    const gap = track.closed ? track.total / whole : step;
    // What does not fill a step is shared by both ends.
    const start = track.closed ? 0 : (track.total - (whole - 1) * gap) / 2;
    for (let i = 0; i < whole; i++) {
      const [a, b, c, d] = [random(), random(), random(), random()] as const;
      const distance = start + (i + (a - 0.5) * brush.varySpacing) * gap;
      const { point, normal } = track.at(
        track.closed ? (distance + track.total) % track.total : distance,
      );
      const { left, right } = reach(Math.max(0, Math.min(1, distance / track.total)));
      const k = scale * ((left + right) / 2) * (1 - b * brush.varySize);
      if (k <= 1e-6) continue;
      const away = (c * 2 - 1) * brush.spread * width;
      const along = brush.follow ? (Math.atan2(normal.x, -normal.y) * 180) / Math.PI : 0;
      const turn = along + brush.turn + (d * 2 - 1) * 180 * brush.varyTurn;
      const m = multiply(
        translation(point.x + normal.x * away, point.y + normal.y * away),
        multiply(
          rotation(turn),
          multiply(scaling(k, k), translation(-motif.width / 2, -motif.height / 2)),
        ),
      );
      for (const part of parts) {
        const d = serializePath(transformSegments(part.segments, m));
        if (joined) together += d;
        else out.push({ ...part.look, d });
      }
    }
  }
  return together && only ? [{ ...only.look, d: together }] : out;
}

type Reach = (at: number) => { left: number; right: number };

/** The parameters at which a curve crosses one of the given places in x. */
function crossings(c: Cubic, xs: readonly number[]): number[] {
  const out: number[] = [];
  const x = (t: number) => cubicPoint(c, t).x;
  for (const at of xs) {
    for (let i = 0; i < 12; i++) {
      let [a, b] = [i / 12, (i + 1) / 12];
      const before = x(a) - at;
      if (before === 0 || before * (x(b) - at) >= 0) continue;
      for (let n = 0; n < 30; n++) {
        const middle = (a + b) / 2;
        if ((x(middle) - at) * before > 0) a = middle;
        else b = middle;
      }
      out.push((a + b) / 2);
    }
  }
  return out.filter((t) => t > 1e-4 && t < 1 - 1e-4).sort((a, b) => a - b);
}

/** One outline of the motif laid along the line. Its x is the distance, its y the way across. */
function bend(
  curves: readonly { closed: boolean; curves: Cubic[] }[],
  track: Track,
  lay: { from: number; along: number; middle: number; across: number },
  reach: Reach,
): Segment[] {
  const out: Segment[] = [];
  const distance = (x: number) => lay.from + x * lay.along;
  const place = (p: Point): Point => {
    const s = distance(p.x);
    const { point, normal } = track.at(s);
    const { left, right } = reach(Math.max(0, Math.min(1, s / track.total)));
    const off = (lay.middle - p.y) * lay.across;
    const by = off * (off > 0 ? left : right);
    return { x: point.x + normal.x * by, y: point.y + normal.y * by };
  };
  const E = 1e-3;
  /** The place at one end of a curve and the way it leaves there, seen from inside the curve. */
  const leave = (a: Point, towards: Point) => {
    const way = { x: towards.x - a.x, y: towards.y - a.y };
    const near = place({ x: a.x + way.x * E, y: a.y + way.y * E });
    const far = place({ x: a.x + way.x * 2 * E, y: a.y + way.y * 2 * E });
    const d = { x: (far.x - near.x) / E, y: (far.y - near.y) / E };
    return { at: { x: near.x - d.x * E, y: near.y - d.y * E }, d };
  };
  const corners = track.corners.map((s) => (s - lay.from) / lay.along);
  for (const { curves: loop, closed } of curves) {
    let last: Point | null = null;
    for (const curve of loop) {
      const cuts = corners.length > 0 ? crossings(curve, corners) : [];
      let from = 0;
      for (const cut of [...cuts, 1]) {
        const turn = track.turnBetween(
          distance(cubicPoint(curve, from).x),
          distance(cubicPoint(curve, cut).x),
        );
        const reachy = Math.abs(cubicPoint(curve, from).x - cubicPoint(curve, cut).x);
        const wide = (reachy * lay.along) / track.total;
        const count = Math.min(48, Math.max(1, Math.ceil(turn / 0.3), Math.ceil(wide * 10)));
        for (let i = 0; i < count; i++) {
          const a = from + ((cut - from) * i) / count;
          const b = from + ((cut - from) * (i + 1)) / count;
          const [, tail] = a > 0 ? splitCubic(curve, a) : [curve, curve];
          const piece = b < 1 ? splitCubic(tail, (b - a) / (1 - a))[0] : tail;
          const third = (p: Point, q: Point) => ({
            x: p.x + (q.x - p.x) / 3,
            y: p.y + (q.y - p.y) / 3,
          });
          // A handle that lies on its point says nothing about the direction.
          const flat = isStraight(piece);
          const h1 = flat ? third(piece[0], piece[3]) : piece[1];
          const h2 = flat ? third(piece[3], piece[0]) : piece[2];
          const p = leave(piece[0], h1);
          const q = leave(piece[3], h2);
          if (!last) out.push({ type: "M", x: p.at.x, y: p.at.y });
          else if (Math.hypot(last.x - p.at.x, last.y - p.at.y) > 1e-2) {
            out.push({ type: "L", x: p.at.x, y: p.at.y });
          }
          const c1 = { x: p.at.x + p.d.x, y: p.at.y + p.d.y };
          const c2 = { x: q.at.x + q.d.x, y: q.at.y + q.d.y };
          out.push(
            isStraight([p.at, c1, c2, q.at])
              ? { type: "L", x: q.at.x, y: q.at.y }
              : { type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: q.at.x, y: q.at.y },
          );
          last = q.at;
        }
        from = cut;
      }
    }
    if (closed && last) out.push({ type: "Z" });
  }
  return out;
}

function bent(tracks: Track[], brush: Bent, width: number, reach: Reach): BrushPart[] {
  const { motif } = brush;
  const flip = multiply(
    translation(brush.flipX ? motif.width : 0, brush.flipY ? motif.height : 0),
    scaling(brush.flipX ? -1 : 1, brush.flipY ? -1 : 1),
  );
  const across = width / motif.height;
  const parts = motif.parts.map((p) => ({
    look: look(brush, p),
    curves: toCubicSubpaths(transformSegments(parsePath(p.d), flip)),
  }));
  const heavy = parts.reduce((n, p) => n + p.curves.reduce((m, c) => m + c.curves.length, 0), 0);
  const all = tracks.reduce((sum, t) => sum + t.total, 0);
  const lays = tracks.flatMap((track) => {
    const whole = { track, from: 0, along: track.total / motif.width };
    if (brush.kind === "art") return [whole];
    const length = motif.width * across * (1 + brush.gap);
    const most = Math.max(1, (MAX_SEGMENTS / Math.max(1, heavy)) * (track.total / all));
    const count = Math.max(1, Math.round(Math.min(track.total / length, most, MAX_COPIES)));
    const step = track.total / count;
    const along = step / (motif.width * (1 + brush.gap));
    const inset = (step - motif.width * along) / 2;
    return Array.from({ length: count }, (_, i) => ({ track, from: i * step + inset, along }));
  });
  return parts.flatMap((part) => {
    const d = lays
      .map(({ track, from, along }) =>
        serializePath(
          bend(part.curves, track, { from, along, middle: motif.height / 2, across }, reach),
        ),
      )
      .join("");
    return d ? [{ ...part.look, d }] : [];
  });
}

const made = new WeakMap<VectorNode, BrushPart[]>();

/** What the brush of a node paints, bottom first. Null when it has none. */
export function brushParts(node: VectorNode): BrushPart[] | null {
  if (node.type === "group" || !node.brush) return null;
  const known = made.get(node);
  if (known) return known;
  const { brush } = node;
  const width = node.strokeWidth ?? 1;
  const segments = shapeSegments(node);
  let out: BrushPart[] = [];
  if (width > 0 && brush.kind === "pen") {
    const d = serializePath(
      varyingOutline(segments, {
        width,
        nib: brush,
        profile: node.strokeProfile,
        dash: node.strokeDash,
      }),
    );
    if (d) out = [{ d, fillRule: "nonzero" }];
  } else if (width > 0 && brush.kind !== "pen") {
    const tracks = toCubicSubpaths(segments)
      .map((s) => new Track(s.curves, s.closed))
      .filter((t) => t.total > 1e-6);
    const [left, right] = (["left", "right"] as const).map((side) =>
      reachAlong(node.strokeProfile ?? EVEN, side),
    ) as [ReturnType<typeof reachAlong>, ReturnType<typeof reachAlong>];
    const reach: Reach = (at) => ({ left: left(at).w, right: right(at).w });
    out =
      brush.kind === "scatter"
        ? scattered(tracks, brush, width, reach)
        : bent(tracks, brush, width, reach);
  }
  made.set(node, out);
  return out;
}
