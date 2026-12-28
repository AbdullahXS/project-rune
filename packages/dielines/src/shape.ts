/** Flat geometry in millimetres, y going down. */
export type Point = readonly [x: number, y: number];
/** A corner of an outline, rounded when it has a radius. */
export type Corner = readonly [x: number, y: number, radius?: number];
export type Line = readonly [Point, Point];
/** A straight piece of an outline, or an arc with its radius. */
export interface Piece {
  a: Point;
  b: Point;
  arc?: { r: number; clockwise: boolean; middle: Point };
}

const EPS = 1e-6;
export const n = (v: number) => Math.round(v * 1000) / 1000 || 0;
export const lengthOf = ([a, b]: Line) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const towards = (from: Point, to: Point, by: number): Point => {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [from[0] + ((to[0] - from[0]) * by) / l, from[1] + ((to[1] - from[1]) * by) / l];
};

export const rect = (x: number, y: number, w: number, h: number, r = 0): Corner[] => [
  [x, y, r],
  [x + w, y, r],
  [x + w, y + h, r],
  [x, y + h, r],
];

/** Straight and round pieces of an outline, in order. */
export function pieces(outline: readonly Corner[]): Piece[] {
  const count = outline.length;
  const cut = outline.map((corner, i) => {
    const p: Point = [corner[0], corner[1]];
    const before = outline[(i + count - 1) % count] as Corner;
    const after = outline[(i + 1) % count] as Corner;
    const [u, v]: [Point, Point] = [
      [before[0], before[1]],
      [after[0], after[1]],
    ];
    const [lu, lv] = [lengthOf([p, u]), lengthOf([p, v])];
    const cos = ((u[0] - p[0]) * (v[0] - p[0]) + (u[1] - p[1]) * (v[1] - p[1])) / (lu * lv || 1);
    const half = Math.acos(Math.min(1, Math.max(-1, cos))) / 2;
    // Neighbouring corners share the side between them.
    const back = Math.min((corner[2] ?? 0) / Math.tan(half), lu / 2, lv / 2);
    if (!(back > 1e-3) || half > Math.PI / 2 - 1e-3) return { from: p, to: p };
    const r = back * Math.tan(half);
    const from = towards(p, u, back);
    const to = towards(p, v, back);
    const side = (p[0] - from[0]) * (to[1] - p[1]) - (p[1] - from[1]) * (to[0] - p[0]);
    const centre = towards(p, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], r / Math.sin(half));
    return { from, to, arc: { r, clockwise: side > 0, middle: towards(centre, p, r) } };
  });
  const out: Piece[] = [];
  cut.forEach((c, i) => {
    if (c.arc) out.push({ a: c.from, b: c.to, arc: c.arc });
    const next = cut[(i + 1) % count] as (typeof cut)[number];
    if (lengthOf([c.to, next.from]) > EPS) out.push({ a: c.to, b: next.from });
  });
  return out;
}

/** The outline as points, arcs in short steps. */
export function flat(outline: readonly Corner[]): Point[] {
  return pieces(outline).flatMap((p): Point[] => {
    if (!p.arc) return [p.a];
    const { r, middle, clockwise } = p.arc;
    // The centre lies on the far side of the chord from the middle of the arc.
    const m: Point = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2];
    const c = towards(middle, m, r);
    const from = Math.atan2(p.a[1] - c[1], p.a[0] - c[0]);
    let sweep = Math.atan2(p.b[1] - c[1], p.b[0] - c[0]) - from;
    if (clockwise && sweep < 0) sweep += Math.PI * 2;
    if (!clockwise && sweep > 0) sweep -= Math.PI * 2;
    const steps = Math.max(2, Math.ceil(Math.abs(sweep) / 0.13));
    return Array.from({ length: steps }, (_, i): Point => {
      const a = from + (sweep * i) / steps;
      return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
    });
  });
}

/** What is left of a straight line after taking away the parts that others cover. */
export function without(line: Line, others: readonly Line[]): Line[] {
  const [a, b] = line;
  const long = lengthOf(line);
  if (long < EPS) return [];
  const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const along = (p: Point) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const off = (p: Point) => Math.abs((p[1] - a[1]) * ux - (p[0] - a[0]) * uy);
  let left: [number, number][] = [[0, long]];
  for (const [p, q] of others) {
    if (off(p) > 1e-4 || off(q) > 1e-4) continue;
    const [low, high] = [Math.min(along(p), along(q)), Math.max(along(p), along(q))];
    left = left.flatMap(([s, e]): [number, number][] => {
      if (high <= s || low >= e) return [[s, e]];
      return [
        [s, Math.max(s, low)],
        [Math.min(e, high), e],
      ];
    });
    left = left.filter(([s, e]) => e - s > 1e-4);
  }
  const at = (d: number): Point => [a[0] + ux * d, a[1] + uy * d];
  return left.map(([s, e]) => [at(s), at(e)]);
}

/** Pieces joined end to end into as few strokes as possible, as path data. */
export function strokes(list: readonly Piece[]): string {
  const same = (p: Point, q: Point) => Math.abs(p[0] - q[0]) < 1e-3 && Math.abs(p[1] - q[1]) < 1e-3;
  const turned = (p: Piece): Piece => ({
    a: p.b,
    b: p.a,
    ...(p.arc && { arc: { ...p.arc, clockwise: !p.arc.clockwise } }),
  });
  const rest = [...list];
  const at = ([x, y]: Point) => `${n(x)} ${n(y)}`;
  let d = "";
  while (rest.length) {
    const chain = [rest.shift() as Piece];
    for (let found = true; found; ) {
      found = false;
      const end = (chain.at(-1) as Piece).b;
      const start = (chain[0] as Piece).a;
      if (same(start, end)) break;
      for (let i = 0; i < rest.length; i++) {
        const p = rest[i] as Piece;
        if (same(p.a, end)) chain.push(p);
        else if (same(p.b, end)) chain.push(turned(p));
        else if (same(p.b, start)) chain.unshift(p);
        else if (same(p.a, start)) chain.unshift(turned(p));
        else continue;
        rest.splice(i, 1);
        found = true;
        break;
      }
    }
    d += `M${at((chain[0] as Piece).a)}`;
    for (const p of chain) {
      d += p.arc
        ? `A${n(p.arc.r)} ${n(p.arc.r)} 0 0 ${p.arc.clockwise ? 1 : 0} ${at(p.b)}`
        : `L${at(p.b)}`;
    }
    if (same((chain[0] as Piece).a, (chain.at(-1) as Piece).b)) d += "Z";
  }
  return d;
}
