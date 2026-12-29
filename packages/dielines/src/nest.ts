/**
 * As many copies of one flat shape on a sheet as fit.
 *
 * Compared: boxes in a grid (quick, wastes the room between flaps); free nesting with no-fit
 * polygons (for mixed shapes, slow, and a cutting die cannot use an irregular result); and a double
 * lattice, where every second copy is turned round and rows slide into each other. For copies of
 * one shape the lattice packs as densely as free nesting in practice and repeats regularly, so it
 * is used here, with the rest of the sheet filled by a second block.
 */
import { EndType, inflatePathsD, JoinType } from "clipper2-ts";
import { boundsOf, type Dieline, silhouette } from "./dieline.ts";
import { flat, type Point } from "./shape.ts";

export interface Copy {
  /** Place of the top left corner of the copy's own frame after turning. */
  x: number;
  y: number;
  turn: 0 | 90 | 180 | 270;
}
export interface Nest {
  copies: Copy[];
  /** Share of the sheet that becomes boxes. */
  used: number;
}
export interface Sheet {
  width: number;
  height: number;
  /** Kept free along the edges, for the grippers of the press. */
  margin: number;
  /** Between the bleeds of neighbours. */
  gap: number;
  /** The fibres of the board must run the same way in every copy: no quarter turns. */
  grain: boolean;
}

export const SHEETS = {
  b1: { label: "B1, 1000 × 700", width: 1000, height: 700 },
  b2: { label: "B2, 700 × 500", width: 700, height: 500 },
  sra3: { label: "SRA3, 450 × 320", width: 450, height: 320 },
  a3: { label: "A3, 420 × 297", width: 420, height: 297 },
} as const;

type Ring = Point[];
const turned = (ring: Ring, turn: Copy["turn"]): Ring => {
  const out = ring.map(([x, y]): Point => {
    if (turn === 90) return [-y, x];
    if (turn === 180) return [-x, -y];
    return turn === 270 ? [y, -x] : [x, y];
  });
  const { x, y } = boundsOf(out);
  return out.map(([u, v]) => [u - x, v - y]);
};
const flipped = (ring: Ring): Ring => ring.map(([x, y]) => [y, x]);
const areaOf = (ring: Ring) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [u, v] = ring[(i + 1) % ring.length] as Point;
      return sum + x * v - u * y;
    }, 0),
  ) / 2;

/** Height of a strip in millimetres. Finer than this no cutting die is made. */
const STRIP = 0.5;
const EPS = 1e-6;

/**
 * Leftmost and rightmost point of an outline in every strip of its height. The widest place of a
 * strip counts, so shapes kept apart by this never touch; sizes along the strip stay exact.
 */
class Profile {
  readonly low: Float64Array;
  readonly high: Float64Array;
  constructor(ring: Ring) {
    const count = Math.ceil(boundsOf(ring).height / STRIP - EPS);
    this.low = new Float64Array(count).fill(Infinity);
    this.high = new Float64Array(count).fill(-Infinity);
    ring.forEach(([x0, y0], i) => {
      const [x1, y1] = ring[(i + 1) % ring.length] as Point;
      // Level edges end where others begin.
      if (Math.abs(y1 - y0) < EPS) return;
      const [top, end] = [Math.min(y0, y1), Math.max(y0, y1)];
      const at = (y: number) =>
        x0 + ((Math.min(end, Math.max(top, y)) - y0) / (y1 - y0)) * (x1 - x0);
      const last = Math.min(count, Math.ceil(end / STRIP - EPS));
      for (let k = Math.max(0, Math.floor(top / STRIP + EPS)); k < last; k++) {
        const [p, q] = [at(k * STRIP), at((k + 1) * STRIP)];
        this.low[k] = Math.min(this.low[k] as number, p, q);
        this.high[k] = Math.max(this.high[k] as number, p, q);
      }
    });
  }
}

/** How far right `b`, lowered by `drop`, has to stand of `a` to be clear of it at every height. */
function apart(a: Profile, b: Profile, drop: number): number {
  let far = -Infinity;
  const exact = drop / STRIP;
  // Between two whole strips both are respected.
  for (const by of new Set([Math.floor(exact + EPS), Math.ceil(exact - EPS)])) {
    const end = Math.min(a.high.length, b.low.length + by);
    for (let k = Math.max(0, by); k < end; k++) {
      far = Math.max(far, (a.high[k] as number) - (b.low[k - by] as number));
    }
  }
  return far;
}

interface Lattice {
  turns: [Copy["turn"], Copy["turn"]];
  /** Second copy of the pair, the next pair in the row, and the next row. */
  second: Point;
  across: number;
  down: Point;
  sizes: [Point, Point];
}

/** Good lattices with these two directions, for a sheet at least this high. */
function lattices(ring: Ring, turns: Lattice["turns"], height: number): Lattice[] {
  const rings = turns.map((t) => turned(ring, t)) as [Ring, Ring];
  const wide = rings.map((r) => new Profile(r)) as [Profile, Profile];
  const tall = rings.map((r) => new Profile(flipped(r))) as [Profile, Profile];
  const sizes = rings.map((r): Point => {
    const b = boundsOf(r);
    return [b.width, b.height];
  }) as [Point, Point];
  const h = sizes[0][1];
  const out: Lattice[] = [];
  const steps = [0];
  const most = Math.min(h * 0.75, height - h);
  for (let d = STRIP * 2; d <= most; d += STRIP * 2) steps.push(d, -d);
  const scored = steps.map((drop) => {
    const first = apart(wide[0], wide[1], drop);
    const across = Math.max(
      first + apart(wide[1], wide[0], -drop),
      // The next pair also has to be clear of the one before.
      apart(wide[0], wide[0], 0),
      apart(wide[1], wide[1], 0),
    );
    return { drop, first, across, cost: across * (h + Math.abs(drop) * 0.35) };
  });
  scored.sort((a, b) => a.cost - b.cost);
  const level = scored.filter((s) => s.drop === 0);
  for (const { drop, first, across } of new Set([...level, ...scored.slice(0, 10)])) {
    const cell: [Point, Point] = [
      [0, 0],
      [first, drop],
    ];
    let best: Point = [0, Infinity];
    // Rows slide sideways to where they sink in deepest.
    const slides = new Set([0, first]);
    for (let i = 1; i < 24; i++) slides.add((across * i) / 24);
    for (const slide of slides) {
      let deep = 0;
      cell.forEach(([ax, ay], i) => {
        cell.forEach(([bx, by], j) => {
          // Rows that sink in deep can also meet the one after the next.
          for (const rows of [1, 2, 3]) {
            const at = (bx + rows * slide - ax) % across;
            for (let turn = -2; turn <= 2; turn++) {
              const need = apart(tall[i as 0 | 1], tall[j as 0 | 1], at + turn * across);
              if (need > -Infinity) deep = Math.max(deep, (need + ay - by) / rows);
            }
          }
        });
      });
      if (deep < best[1] - 1e-6) best = [slide, deep];
    }
    out.push({ turns, second: [first, drop], across, down: best, sizes });
  }
  return out;
}

/** The copies of a lattice that lie on a sheet, with its first row at the top. */
function lay(l: Lattice, width: number, height: number): Copy[] {
  const out: Copy[] = [];
  const top = Math.max(0, -l.second[1]);
  const eps = 1e-6;
  for (let row = 0; row < 500; row++) {
    const y = top + row * l.down[1];
    if (y + Math.min(0, l.second[1]) > height) break;
    // Rows slide one way; whole steps are taken back so that each starts at the left edge.
    const slide = (row * l.down[0]) % l.across;
    for (let i = -2; i * l.across + slide <= width; i++) {
      const x = i * l.across + slide;
      [
        [x, y],
        [x + l.second[0], y + l.second[1]],
      ].forEach(([u, v], k) => {
        const [w, h] = l.sizes[k as 0 | 1];
        const [a, b] = [u as number, v as number];
        if (a < -eps || b < -eps || a + w > width + eps || b + h > height + eps) return;
        out.push({ x: Math.max(0, a), y: Math.max(0, b), turn: l.turns[k as 0 | 1] });
      });
    }
  }
  return out;
}

/** Outline that has to stay free around one copy: the cut with its bleed, and half the gap. */
export function footprint(d: Dieline, gap: number): Ring {
  const whole = silhouette(d.net);
  const by = d.bleed + gap / 2;
  const grown = by > 0 ? inflatePathsD(whole, by, JoinType.Miter, EndType.Polygon, 2, 4) : whole;
  const rings = grown.map((r) => r.map((p): Point => [p.x, p.y]));
  rings.sort((a, b) => areaOf(b) - areaOf(a));
  return rings[0] as Ring;
}

/** Straight rows of boxes: what most tools do, kept to compare with. */
export function grid(d: Dieline, sheet: Sheet): number {
  const { width, height } = boundsOf(footprint(d, sheet.gap));
  const [W, H] = [
    sheet.width - 2 * sheet.margin + sheet.gap,
    sheet.height - 2 * sheet.margin + sheet.gap,
  ];
  const count = (w: number, h: number) => Math.floor(W / w + 1e-9) * Math.floor(H / h + 1e-9);
  return sheet.grain ? count(width, height) : Math.max(count(width, height), count(height, width));
}

/**
 * The smallest sheet that takes one box with this edge around it, in whole millimetres. The box
 * stands as it is drawn; without a grain to keep to, the sheet may be turned as well.
 */
export function leastSheet(d: Dieline, margin: number): { width: number; height: number } {
  // A gap lies between boxes only.
  const { width, height } = boundsOf(footprint(d, 0));
  const whole = (v: number) => Math.ceil(v + 2 * margin - 1e-6);
  return { width: whole(width), height: whole(height) };
}

export function nest(d: Dieline, sheet: Sheet): Nest {
  const ring = turned(footprint(d, sheet.gap), 0);
  // Half a gap lies around every copy, also at the edge of the sheet, where it is not needed.
  const W = sheet.width - 2 * sheet.margin + sheet.gap;
  const H = sheet.height - 2 * sheet.margin + sheet.gap;
  const pairs: Lattice["turns"][] = [
    [0, 180],
    [0, 0],
  ];
  if (!sheet.grain) pairs.push([90, 270], [90, 90]);
  const all = pairs.flatMap((turns) => lattices(ring, turns, H));
  const fill = (w: number, h: number): Copy[] =>
    all.reduce<Copy[]>((best, l) => {
      const got = lay(l, w, h);
      return got.length > best.length ? got : best;
    }, []);
  let best = fill(W, H);
  // Part of the sheet in one way, what is left beside or below it in the other.
  const cuts = (long: number, side: 0 | 1) => {
    const sizes = [...new Set(all.map((l) => (side ? l.down[1] : l.across / 2)))];
    const at = new Set<number>();
    for (const s of sizes) {
      for (let i = 1; i * s < long && i < 40; i++) at.add(Math.round((long - i * s) * 100) / 100);
    }
    // A few are enough; the pattern repeats.
    const list = [...at].sort((a, b) => a - b);
    const every = Math.max(1, Math.ceil(list.length / 24));
    return list.filter((_, i) => i % every === 0);
  };
  const least = Math.min(...all.flatMap((l) => l.sizes.map((s) => Math.min(...s))));
  for (const side of [0, 1] as const) {
    for (const cut of cuts(side ? H : W, side)) {
      if (cut < least) continue;
      const a = side ? fill(W, cut) : fill(cut, H);
      // Where the first block really ends, so that the second can start there.
      const end = a.reduce((m, c) => {
        const [w, h] = [boundsOf(ring).width, boundsOf(ring).height];
        const lying = c.turn % 180 !== 0;
        return Math.max(m, side ? c.y + (lying ? w : h) : c.x + (lying ? h : w));
      }, 0);
      const rest = (side ? H : W) - end;
      if (rest < least) continue;
      const b = side ? fill(W, rest) : fill(rest, H);
      if (a.length + b.length > best.length) {
        best = [
          ...a,
          ...b.map((c) => ({ ...c, x: c.x + (side ? 0 : end), y: c.y + (side ? end : 0) })),
        ];
      }
    }
  }
  const inset = sheet.margin;
  const net = areaOf(footprint({ ...d, bleed: 0 }, 0));
  return {
    copies: best.map((c) => ({ ...c, x: c.x + inset, y: c.y + inset })),
    used: (best.length * net) / (sheet.width * sheet.height),
  };
}
