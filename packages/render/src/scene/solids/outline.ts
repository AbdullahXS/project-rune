import type { Vec2 } from "@rune/document";
import { type Cubic, toCubicSubpaths } from "@rune/graphics";
import {
  differenceD,
  EndType,
  FillRule,
  inflatePathsD,
  intersectD,
  JoinType,
  unionD,
} from "clipper2-ts";

/** Closed outlines as points, y up. After `merge`: areas run anticlockwise, holes clockwise. */
export type Ring = Vec2[];
export type Rule = "nonzero" | "evenodd";
export type Flat = { points: Ring; closed: boolean };

/** Largest turn between two pieces of a curve; anything sharper is a corner of the design. */
const STEP = (6 * Math.PI) / 180;
export const CORNER = Math.cos((22 * Math.PI) / 180);

const angleBetween = (ax: number, ay: number, bx: number, by: number) =>
  Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));

function curveSteps([a, b, c, d]: Cubic): number {
  const legs = [
    [b.x - a.x, b.y - a.y],
    [c.x - b.x, c.y - b.y],
    [d.x - c.x, d.y - c.y],
  ].filter(([x = 0, y = 0]) => Math.hypot(x, y) > 1e-9) as [number, number][];
  let turn = 0;
  for (let i = 1; i < legs.length; i++) {
    const [p, q] = [legs[i - 1], legs[i]] as [[number, number], [number, number]];
    turn += angleBetween(p[0], p[1], q[0], q[1]);
  }
  return turn < 1e-3 ? 1 : Math.min(64, Math.max(2, Math.ceil(turn / STEP)));
}

/** `place` takes the source's pixels to the solid's own, y up. */
export function flatten(
  segments: Parameters<typeof toCubicSubpaths>[0],
  place: (x: number, y: number) => Vec2,
): Flat[] {
  return toCubicSubpaths(segments).map(({ curves, closed }) => {
    const points: Ring = [];
    const first = curves[0]?.[0];
    if (first) points.push(place(first.x, first.y));
    for (const curve of curves) {
      const [a, b, c, d] = curve;
      const steps = curveSteps(curve);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const r = 1 - t;
        const w = [r * r * r, 3 * r * r * t, 3 * r * t * t, t * t * t] as const;
        points.push(
          place(
            w[0] * a.x + w[1] * b.x + w[2] * c.x + w[3] * d.x,
            w[0] * a.y + w[1] * b.y + w[2] * c.y + w[3] * d.y,
          ),
        );
      }
    }
    return { points, closed };
  });
}

type Paths = { x: number; y: number }[][];
const toPaths = (rings: Ring[]): Paths => rings.map((r) => r.map(([x, y]) => ({ x, y })));
/** The library works on whole numbers; this many decimals keep a thousandth of a pixel. */
const DECIMALS = 4;

/** Points closer than this are one point: slivers would turn into wrong normals. */
function clean(paths: Paths): Ring[] {
  return paths.flatMap((path) => {
    const ring: Ring = [];
    for (const { x, y } of path) {
      const last = ring.at(-1);
      if (!last || Math.hypot(x - last[0], y - last[1]) > 2e-3) ring.push([x, y]);
    }
    const [first, last] = [ring[0], ring.at(-1)];
    if (first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) <= 2e-3) ring.pop();
    return ring.length > 2 ? [ring] : [];
  });
}

const RULES = { nonzero: FillRule.NonZero, evenodd: FillRule.EvenOdd };
/** One area without overlaps: variable fonts and drawings overlap their outlines on purpose. */
export const merge = (rings: Ring[], rule: Rule = "nonzero"): Ring[] =>
  rings.length ? clean(unionD(toPaths(rings), RULES[rule], DECIMALS)) : [];

export const subtract = (rings: Ring[], other: Ring[]): Ring[] =>
  rings.length && other.length
    ? clean(differenceD(toPaths(rings), toPaths(other), FillRule.NonZero, DECIMALS))
    : rings;

export const intersect = (rings: Ring[], other: Ring[]): Ring[] =>
  rings.length && other.length
    ? clean(intersectD(toPaths(rings), toPaths(other), FillRule.NonZero, DECIMALS))
    : [];

const JOINS = { miter: JoinType.Miter, round: JoinType.Round, bevel: JoinType.Bevel };
const ENDS = { butt: EndType.Butt, round: EndType.Round, square: EndType.Square };

/** The area a drawn line covers. */
export function strokeArea(
  flats: Flat[],
  width: number,
  cap: keyof typeof ENDS,
  join: keyof typeof JOINS,
): Ring[] {
  const half = width / 2;
  if (!(half > 0)) return [];
  // Steps of the round ends and joins, as fine as those of curves.
  const tolerance = half * (1 - Math.cos(STEP / 2));
  const grown = [true, false].flatMap((closed) => {
    const paths = toPaths(flats.filter((f) => f.closed === closed).map((f) => f.points));
    if (!paths.length) return [];
    const end = closed ? EndType.Joined : ENDS[cap];
    return inflatePathsD(paths, half, JOINS[join], end, 4, DECIMALS, tolerance);
  });
  return grown.length ? clean(unionD(grown, FillRule.NonZero, DECIMALS)) : [];
}

export const area = (ring: Ring): number => {
  let sum = 0;
  ring.forEach(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length] as Vec2;
    sum += x * ny - nx * y;
  });
  return sum / 2;
};

export function contains(ring: Ring, [x, y]: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i] as Vec2;
    const [bx, by] = ring[j] as Vec2;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
