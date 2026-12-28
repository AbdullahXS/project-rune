/** Finds the exact point someone means near the pointer. */
import type { DraftAnchor, Drafting, DraftSide } from "@rune/document";
import { boxAt, crossings, dist, nearest, type P, segAt, tangentPoints } from "./geom.ts";
import {
  type AnchorPoint,
  anchorsOf,
  DraftIndex,
  isShape,
  type Piece,
  type Shape,
} from "./model.ts";
import { BoxTree } from "./tree.ts";

export const SNAPS = [
  "end",
  "crossing",
  "centre",
  "mid",
  "quarter",
  "tangent",
  "perpendicular",
  "on",
  "grid",
] as const;
export type SnapKind = (typeof SNAPS)[number];

export interface Snap {
  p: P;
  kind: SnapKind;
  /** How to hold on to the point when the geometry changes. */
  anchor: DraftAnchor;
  /** The shape it lies on. */
  side?: DraftSide;
}

/**
 * How much closer than a rank below something has to be to win: an end beats the middle of a line
 * beside it, and any point beats "somewhere on the line".
 */
const RANK: Record<SnapKind, number> = {
  end: 0,
  crossing: 0,
  centre: 0.1,
  mid: 0.15,
  quarter: 0.2,
  tangent: 0.2,
  perpendicular: 0.2,
  on: 1,
  grid: 2,
};
/** More pieces than this at the pointer cannot be told apart anyway. */
const MOST = 48;

export interface SnapOptions {
  /** Catching distance in millimetres of the drawing. */
  reach: number;
  kinds?: ReadonlySet<SnapKind>;
  /** The point a line is being drawn from, for tangents and perpendiculars. */
  from?: P | null;
  /** Shapes that are being moved. */
  without?: ReadonlySet<string>;
  /** Millimetres between grid points; 0 is no grid. */
  grid?: number;
}

export class Snapper {
  readonly index: DraftIndex;
  private readonly all: Drafting["entities"];
  /** Centres lie away from their circles, so they have a tree of their own. */
  private readonly centres: { p: P; id: string; s: number }[] = [];
  private readonly centreTree: BoxTree;

  constructor(d: Pick<Drafting, "entities" | "layers">, index = new DraftIndex(d)) {
    this.index = index;
    this.all = d.entities;
    for (const { id, s, seg } of index.pieces) {
      if (seg.k === "a") this.centres.push({ p: seg.c, id, s });
    }
    this.centreTree = new BoxTree(this.centres.map((c) => boxAt(c.p, 0)));
  }

  /** The shape under the pointer. */
  pick(
    p: P,
    reach: number,
    without?: ReadonlySet<string>,
  ): (Piece & { d: number; t: number; p: P }) | null {
    let best: (Piece & { d: number; t: number; p: P }) | null = null;
    for (const piece of this.index.near(boxAt(p, reach))) {
      if (without?.has(piece.id)) continue;
      const at = nearest(piece.seg, p);
      if (at.d <= reach && at.d < (best?.d ?? Infinity)) best = { ...piece, ...at };
    }
    return best;
  }

  snap(p: P, { reach, kinds, from, without, grid = 0 }: SnapOptions): Snap | null {
    const wants = (k: SnapKind) => !kinds || kinds.has(k);
    let best: Snap | null = null;
    let score = Infinity;
    const offer = (at: P, kind: SnapKind, anchor: DraftAnchor, side?: DraftSide) => {
      if (!wants(kind)) return;
      const d = dist(at, p);
      if (d > reach) return;
      const s = d / reach + RANK[kind];
      if (s < score) {
        score = s;
        best = { p: at, kind, anchor, ...(side && { side }) };
      }
    };

    let near = this.index
      .near(boxAt(p, reach))
      .filter((n) => !without?.has(n.id))
      .map((n) => ({ ...n, ...nearest(n.seg, p) }))
      .filter((n) => n.d <= reach);
    if (near.length > MOST) near = near.sort((a, b) => a.d - b.d).slice(0, MOST);
    const ref = (n: Piece): DraftSide =>
      this.all[n.id]?.type === "polyline" ? { e: n.id, s: n.s } : { e: n.id };

    for (const n of near) {
      const side = ref(n);
      const e = this.all[n.id];
      if (isShape(e)) for (const a of pointsBeside(e, n)) offer(a.p, a.kind, a.a, side);
      if (from) {
        if (n.seg.k === "a") {
          for (const at of tangentPoints(from, n.seg.c, n.seg.r)) {
            if (nearest(n.seg, at).d < reach * 1e-3)
              offer(at, "tangent", { p: [at[0], at[1]] }, side);
          }
        }
        const foot = nearest(n.seg, from, true);
        if (nearest(n.seg, foot.p).d < reach * 1e-3 && foot.d > reach * 1e-3) {
          offer(foot.p, "perpendicular", { p: [foot.p[0], foot.p[1]] }, side);
        }
      }
      offer(n.p, "on", { p: [n.p[0], n.p[1]] }, side);
    }
    if (wants("crossing")) {
      for (let i = 0; i < near.length; i++) {
        for (let j = i + 1; j < near.length; j++) {
          const [a, b] = [near[i] as (typeof near)[0], near[j] as (typeof near)[0]];
          // Neighbouring sides meet in a corner, which is an end already.
          if (a.id === b.id && Math.abs(a.s - b.s) === 1) continue;
          for (const h of crossings(a.seg, b.seg)) {
            offer(h.p, "crossing", { x: [ref(a), ref(b)], near: [h.p[0], h.p[1]] }, ref(a));
          }
        }
      }
    }
    if (wants("centre")) {
      const centre = (c: { p: P; id: string; s: number }) => {
        if (without?.has(c.id)) return;
        const poly = this.all[c.id]?.type === "polyline";
        offer(c.p, "centre", poly ? { p: c.p as [number, number] } : { e: c.id, at: "centre" }, {
          e: c.id,
          ...(poly && { s: c.s }),
        });
      };
      for (const i of this.centreTree.within(boxAt(p, reach))) {
        centre(this.centres[i] as { p: P; id: string; s: number });
      }
    }
    if (!best && grid > 0 && wants("grid")) {
      const at: P = [Math.round(p[0] / grid) * grid, Math.round(p[1] / grid) * grid];
      // The grid pulls everywhere, however far apart its points are.
      return { p: at, kind: "grid", anchor: { p: [at[0], at[1]] } };
    }
    return best;
  }
}

/** The points of a shape at one of its sides; a coastline has thousands of others. */
function pointsBeside(e: Shape, { s, seg }: Piece): AnchorPoint[] {
  if (e.type !== "polyline") return anchorsOf(e).filter((a) => a.kind !== "centre");
  const out: AnchorPoint[] = [{ a: { e: e.id, m: s }, p: segAt(seg, 0.5), kind: "mid" }];
  for (const v of [s, (s + 1) % e.points.length]) {
    const p = e.points[v];
    if (p) out.push({ a: { e: e.id, v }, p: [p[0], p[1]], kind: "end" });
  }
  return out;
}
