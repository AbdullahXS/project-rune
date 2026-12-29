/** Cutting shapes to an outline, for clip paths and patterns of imported files. */
import { FillRule } from "path-bool";
import { combine, pathData } from "./boolean.ts";
import { type Rect, unionRects } from "./geometry.ts";
import type { Point } from "./matrix.ts";
import { parsePath } from "./path.ts";
import { flattenPath } from "./path-tools.ts";

/** An outline in the coordinates of the drawing. Only what lies inside is shown. */
export interface Cut {
  d: string;
  evenodd: boolean;
  /** The outline as straight pieces, for quick tests. */
  loops: readonly (readonly Point[])[];
  box: Rect;
  /** Set when the outline is an upright rectangle. */
  rect: Rect | null;
}

const boxOf = (points: readonly Point[]): Rect | null =>
  unionRects(points.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 })));

export function cutOf(d: string, evenodd: boolean): Cut | null {
  const loops = flattenPath(parsePath(d), 12).map((s) => s.points);
  const box = boxOf(loops.flat());
  if (!box) return null;
  const only = loops.length === 1 ? (loops[0] as Point[]) : null;
  const near = (a: number, b: number) =>
    Math.abs(a - b) < 1e-3 * Math.max(1, box.width, box.height);
  const upright =
    only &&
    only.length >= 4 &&
    only.length <= 6 &&
    only.every(
      (p) =>
        (near(p.x, box.x) || near(p.x, box.x + box.width)) &&
        (near(p.y, box.y) || near(p.y, box.y + box.height)),
    ) &&
    only.every((p, i) => {
      const q = only[(i + 1) % only.length] as Point;
      return near(p.x, q.x) || near(p.y, q.y);
    });
  return { d, evenodd, loops, box, rect: upright ? box : null };
}

function inside(cut: Cut, p: Point): boolean {
  let winding = 0;
  let crossings = 0;
  for (const loop of cut.loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i] as Point;
      const b = loop[(i + 1) % loop.length] as Point;
      if (a.y <= p.y === b.y <= p.y) continue;
      const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (x <= p.x) continue;
      crossings++;
      winding += b.y > a.y ? 1 : -1;
    }
  }
  return cut.evenodd ? crossings % 2 === 1 : winding !== 0;
}

/** Whether a straight piece touches a box (Liang and Barsky). */
function touches(a: Point, b: Point, r: Rect): boolean {
  let from = 0;
  let to = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - r.x],
    [dx, r.x + r.width - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.height - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) from = Math.max(from, t);
    else to = Math.min(to, t);
    if (from > to) return false;
  }
  return true;
}

/** How a box lies to an outline: wholly inside, wholly outside, or neither. */
export function lies(box: Rect, cut: Cut, slack = 0): "inside" | "outside" | "across" {
  const { x, y, width, height } = cut.box;
  if (box.x > x + width || box.y > y + height) return "outside";
  if (box.x + box.width < x || box.y + box.height < y) return "outside";
  const small: Rect = {
    x: box.x + slack,
    y: box.y + slack,
    width: Math.max(0, box.width - 2 * slack),
    height: Math.max(0, box.height - 2 * slack),
  };
  if (cut.rect) {
    return small.x >= x - 1e-6 &&
      small.y >= y - 1e-6 &&
      small.x + small.width <= x + width + 1e-6 &&
      small.y + small.height <= y + height + 1e-6
      ? "inside"
      : "across";
  }
  for (const loop of cut.loops) {
    for (let i = 0; i < loop.length; i++) {
      if (touches(loop[i] as Point, loop[(i + 1) % loop.length] as Point, small)) return "across";
    }
  }
  return inside(cut, { x: small.x + small.width / 2, y: small.y + small.height / 2 })
    ? "inside"
    : "outside";
}

const rule = (evenodd: boolean) => (evenodd ? FillRule.EvenOdd : FillRule.NonZero);

/** The part of a filled outline that lies inside all cuts. Empty when nothing does. */
export function cutPath(d: string, evenodd: boolean, cuts: readonly Cut[]): string {
  let now = d;
  let odd = evenodd;
  for (const cut of cuts) {
    if (!now) return "";
    now = pathData(
      combine(
        [
          { d: now, rule: rule(odd) },
          { d: cut.d, rule: rule(cut.evenodd) },
        ],
        "intersect",
      ),
    );
    odd = false;
  }
  return now;
}
