/**
 * The closed field of lines around a point: a room between walls, whatever shapes the walls are
 * made of. Walks along the walls from crossing to crossing, always taking the sharpest turn towards
 * the field, so only what borders it is looked at and not the whole plan.
 */
import type { DraftEntity } from "@rune/document";
import {
  angleOf,
  areaUnder,
  type Box,
  boxAt,
  crossings,
  dist,
  inside,
  joinBoxes,
  mul,
  nearest,
  nearFor,
  type P,
  reversed,
  type Seg,
  segAt,
  segBox,
  segLength,
  segPart,
  segStart,
  segTangent,
  turn,
} from "./geom.ts";
import { type Entities, isClosed, isShape, piecesOf } from "./model.ts";
import { BoxTree } from "./tree.ts";

/** Outlines of an area; what lies in an odd number of them is inside. */
export type Region = Seg[][];

const MOST_STEPS = 20_000;

/** Lines that can border a field. Kept between looks, because crossings are found only once. */
export class Walls {
  readonly segs: Seg[];
  readonly names: string[];
  private readonly tree: BoxTree;
  private readonly nodes = new Map<number, number[]>();
  constructor(shapes: Iterable<DraftEntity>) {
    this.segs = [];
    this.names = [];
    for (const e of shapes) {
      for (const s of piecesOf(e)) {
        if (segLength(s) <= nearFor(segStart(s))) continue;
        this.segs.push(s);
        this.names.push(e.id);
      }
    }
    this.tree = new BoxTree(this.segs.map(segBox));
  }
  near(box: Box): number[] {
    return this.tree.within(box);
  }
  /** Positions on a wall where others touch it, with its two ends. */
  stops(i: number): number[] {
    let out = this.nodes.get(i);
    if (out) return out;
    const s = this.segs[i] as Seg;
    out = [0, 1];
    for (const j of this.near(segBox(s))) {
      if (j === i) continue;
      const o = this.segs[j] as Seg;
      for (const h of crossings(s, o)) out.push(Math.max(0, Math.min(1, h.t)));
      // Walls lying on one another have no crossing, but their ends are stops all the same.
      for (const p of [segStart(o), segAt(o, 1)]) {
        const n = nearest(s, p);
        if (n.d <= nearFor(p) * 4) out.push(n.t);
      }
    }
    out.sort((a, b) => a - b);
    this.nodes.set(i, out);
    return out;
  }
}

interface Step {
  i: number;
  /** Along the wall or against it. */
  on: boolean;
  t: number;
}
const bend = (s: Seg, on: boolean): number =>
  s.k === "l" ? 0 : ((s.sweep > 0 ? 1 : -1) * (on ? 1 : -1)) / s.r;
const heading = (s: Seg, t: number, on: boolean): number => {
  const d = segTangent(s, t);
  return angleOf(on ? d : mul(d, -1));
};

/** From a place on a wall round the field on its left. Null when the way does not close. */
function walk(walls: Walls, start: Step): { segs: Seg[]; used: Set<number> } | null {
  const out: Seg[] = [];
  const used = new Set<number>();
  let at: Step = start;
  let first: Step | null = null;
  for (let count = 0; count < MOST_STEPS; count++) {
    const s = walls.segs[at.i] as Seg;
    const slack = (nearFor(segStart(s)) * 4) / segLength(s);
    const stops = walls.stops(at.i);
    const from = at.t;
    const to = at.on
      ? (stops.find((t) => t > from + slack) ?? 1)
      : (stops.findLast((t) => t < from - slack) ?? 0);
    if (first) {
      const part = segPart(s, Math.min(from, to), Math.max(from, to));
      out.push(at.on ? part : reversed(part));
      used.add(at.i);
    }
    const p = segAt(s, to);
    const back = turn(heading(s, to, at.on) + Math.PI);
    const backBend = bend(s, !at.on);
    let best: { step: Step; angle: number; bend: number } | null = null;
    const near = nearFor(p) * 4;
    for (const j of walls.near(boxAt(p, near))) {
      const o = walls.segs[j] as Seg;
      const n = nearest(o, p);
      if (n.d > near) continue;
      const end = near / segLength(o);
      const round = o.k === "a" && Math.abs(o.sweep) >= Math.PI * 2 - 1e-12;
      for (const on of [true, false]) {
        let t = n.t;
        if (on ? t >= 1 - end : t <= end) {
          if (!round) continue;
          t = on ? 0 : 1;
        }
        let angle = turn(back - heading(o, t, on));
        const b = bend(o, on);
        if (j === at.i && on !== at.on && Math.abs(t - to) <= end * 2) angle = 7;
        else if (angle < 1e-7 || angle > Math.PI * 2 - 1e-7) angle = b < backBend ? 0 : 6.9;
        if (!best || angle < best.angle - 1e-7 || (angle < best.angle + 1e-7 && b > best.bend)) {
          best = { step: { i: j, on, t }, angle, bend: b };
        }
      }
    }
    // A wall that ends in the open: back along its other side.
    const next = best?.step ?? { i: at.i, on: !at.on, t: to };
    if (first && next.i === first.i && next.on === first.on && Math.abs(next.t - first.t) < 1e-9) {
      return { segs: out, used };
    }
    first ??= next;
    at = next;
  }
  return null;
}

const signedArea = (loop: readonly Seg[]): number => {
  const o = segStart(loop[0] as Seg);
  return loop.reduce((sum, s) => sum + areaUnder(s, o), 0);
};

/** The field around `p` with its islands left out, and the shapes that border it. */
export function fieldAround(
  shapes: Iterable<DraftEntity> | Walls,
  p: P,
): { region: Region; of: string[] } | null {
  const walls = shapes instanceof Walls ? shapes : new Walls(shapes);
  if (walls.segs.length === 0) return null;
  const box = joinBoxes(walls.segs.map(segBox)) as Box;
  const reach: Seg = { k: "l", a: p, b: [box.x1 + (box.x1 - box.x0) + 1, p[1]] };
  const hits: { x: number; i: number; t: number }[] = [];
  for (const i of walls.near(segBox(reach))) {
    for (const h of crossings(reach, walls.segs[i] as Seg)) hits.push({ x: h.p[0], i, t: h.u });
  }
  hits.sort((a, b) => a.x - b.x);
  const passed = new Set<number>();
  let outer: { segs: Seg[]; used: Set<number> } | null = null;
  for (const h of hits.slice(0, 2000)) {
    if (passed.has(h.i)) continue;
    const s = walls.segs[h.i] as Seg;
    const d = segTangent(s, h.t);
    // The ray comes from the left of a wall that leads upwards.
    const loop = walk(walls, { i: h.i, on: d[1] > 0, t: h.t });
    if (!loop) continue;
    if (signedArea(loop.segs) > nearFor(p) && inside(loop.segs, p)) {
      outer = loop;
      break;
    }
    // An island beside the point: look past it.
    for (const i of loop.used) passed.add(i);
  }
  if (!outer) return null;

  const region: Region = [outer.segs];
  const names = new Set([...outer.used].map((i) => walls.names[i] as string));
  const seen = new Set(outer.used);
  const islands: { segs: Seg[]; used: Set<number> }[] = [];
  const within = joinBoxes(outer.segs.map(segBox)) as Box;
  for (const i of walls.near(within)) {
    if (seen.has(i)) continue;
    // Everything connected to this wall is one island, or part of the outline itself.
    const group = [i];
    seen.add(i);
    let joinsOuter = false;
    for (let k = 0; k < group.length; k++) {
      const s = walls.segs[group[k] as number] as Seg;
      for (const j of walls.near(segBox(s))) {
        if (j === group[k]) continue;
        const o = walls.segs[j] as Seg;
        if (crossings(s, o).length === 0) continue;
        if (outer.used.has(j)) joinsOuter = true;
        else if (!seen.has(j)) {
          seen.add(j);
          group.push(j);
        }
      }
    }
    const probe = segAt(walls.segs[i] as Seg, 0.5);
    if (joinsOuter || !inside(outer.segs, probe)) continue;
    // From its rightmost point round the outside.
    let right = { i, t: 0, x: -Infinity };
    for (const j of group) {
      const s = walls.segs[j] as Seg;
      const box = segBox(s);
      if (box.x1 <= right.x) continue;
      const t = nearest(s, [box.x1, (box.y0 + box.y1) / 2]).t;
      const at = [t, 0, 1].sort((a, b) => segAt(s, b)[0] - segAt(s, a)[0])[0] as number;
      right = { i: j, t: at, x: box.x1 };
    }
    const mid = Math.max(0.001, Math.min(0.999, right.t));
    for (const on of [true, false]) {
      const loop = walk(walls, { i: right.i, on, t: mid });
      if (!loop || signedArea(loop.segs) >= -nearFor(p)) continue;
      islands.push(loop);
      break;
    }
  }
  for (const island of islands) {
    // What stands on an island is no concern of the field around it.
    const p = segAt(island.segs[0] as Seg, 0.5);
    if (islands.some((o) => o !== island && inside(o.segs, p))) continue;
    region.push(island.segs);
    for (const j of island.used) names.add(walls.names[j] as string);
  }
  return { region, of: [...names] };
}

/** The area a hatch covers now; null when its outline is open or gone. */
export function regionOf(all: Entities, of: readonly string[], seed?: P): Region | null {
  const shapes = of.flatMap((id) => (Object.hasOwn(all, id) ? [all[id] as DraftEntity] : []));
  if (shapes.length === 0) return null;
  if (seed) return fieldAround(shapes, seed)?.region ?? null;
  const loops = shapes.filter((e) => isShape(e) && isClosed(e)).map((e) => [...piecesOf(e)]);
  return loops.length > 0 ? loops : null;
}

/**
 * The same area said by whole shapes when it can be, so that it follows them wherever they go.
 */
export function boundaryAt(
  all: Entities,
  walls: Walls,
  p: P,
): { of: string[]; seed?: P; region: Region } | null {
  const found = fieldAround(walls, p);
  if (!found || found.of.length > 500) return null;
  const closed = found.of.map((id) => all[id]).filter((e) => isShape(e) && isClosed(e));
  const whole =
    closed.length === found.of.length &&
    Math.abs(regionArea(found.region) - evenArea(closed as DraftEntity[])) <
      1e-6 * regionArea(found.region);
  return { region: found.region, of: found.of, ...(!whole && { seed: p }) };
}
/** Of outlines that do not cross: the largest, less what lies in it. */
function evenArea(shapes: readonly DraftEntity[]): number {
  const areas = shapes.map((e) => Math.abs(signedArea(piecesOf(e))));
  const most = Math.max(...areas);
  return 2 * most - areas.reduce((a, b) => a + b, 0);
}
export function regionArea(region: Region): number {
  const areas = region.map((l) => Math.abs(signedArea(l)));
  const most = Math.max(0, ...areas);
  return 2 * most - areas.reduce((a, b) => a + b, 0);
}
/** Some point well inside an area. */
export function pointIn(region: Region): P | null {
  const segs = region.flat();
  let best: P | null = null;
  let room = 0;
  for (const s of segs.slice(0, 200)) {
    const m = segAt(s, 0.5);
    const d = segTangent(s, 0.5);
    for (const side of [1, -1]) {
      // Halfway to whatever lies opposite.
      let far = Infinity;
      const ray: Seg = {
        k: "l",
        a: m,
        b: [m[0] - d[1] * side * 1e7, m[1] + d[0] * side * 1e7],
      };
      for (const o of segs) {
        for (const h of crossings(ray, o)) {
          const gap = dist(h.p, m);
          if (gap > nearFor(m) * 100) far = Math.min(far, gap);
        }
      }
      if (far === Infinity || far / 2 <= room) continue;
      const p: P = [m[0] - (d[1] * side * far) / 2, m[1] + (d[0] * side * far) / 2];
      if (!inside(segs, p)) continue;
      best = p;
      room = far / 2;
    }
  }
  return best;
}
