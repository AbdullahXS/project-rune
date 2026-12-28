/**
 * Many small rectangles into one as small as possible.
 *
 * Compared: shelves (rows as high as their tallest, quick and wasteful), skyline (quick, loses what
 * lies under an overhang) and MaxRects (Jylänki 2010, keeps every free rectangle, best fill). This
 * is MaxRects, run in several orders and widths. Each run gets a bin smaller than the best result
 * so far, so a run either improves on it or stops at the first rectangle that does not fit.
 */
import type { Rect } from "./pixels.ts";

export interface PackOptions {
  /** Longest side of the sheet. */
  side: number;
  /** Sides are powers of two, as old hardware and texture compression want. */
  power?: boolean;
  /** Rectangles may be turned a quarter. */
  turn?: boolean;
}
export interface Placed {
  width: number;
  height: number;
  /** In the order of the input; `w` and `h` as given, also when turned. */
  rects: (Rect & { turned: boolean })[];
}
interface Size {
  w: number;
  h: number;
}
type Score = (free: Rect, w: number, h: number) => [number, number];

const FITS: Score[] = [
  // Lowest, then leftmost.
  (f, _, h) => [f.y + h, f.x],
  // Least left over on the shorter side.
  (f, w, h) => [Math.min(f.w - w, f.h - h), Math.max(f.w - w, f.h - h)],
  // Smallest hole that takes it.
  (f, w, h) => [f.w * f.h - w * h, Math.min(f.w - w, f.h - h)],
];
const ORDERS: ((a: Size, b: Size) => number)[] = [
  (a, b) => b.h - a.h || b.w - a.w,
  (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h),
  (a, b) => b.w * b.h - a.w * a.h || b.h - a.h,
  (a, b) => b.w - a.w || b.h - a.h,
];
const holds = (a: Rect, b: Rect) =>
  b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

function fill(
  sizes: readonly Size[],
  order: readonly number[],
  bin: Size,
  score: Score,
  turn: boolean,
): Placed["rects"] | null {
  let free: Rect[] = [{ x: 0, y: 0, ...bin }];
  const out: Placed["rects"] = new Array(sizes.length);
  for (const i of order) {
    const { w, h } = sizes[i] as Size;
    let best: { x: number; y: number; w: number; h: number; turned: boolean } | null = null;
    let [first, second] = [Infinity, Infinity];
    for (const f of free) {
      for (const turned of turn && w !== h ? [false, true] : [false]) {
        const [a, b] = turned ? [h, w] : [w, h];
        if (a > f.w || b > f.h) continue;
        const [s, t] = score(f, a, b);
        if (s < first || (s === first && t < second)) {
          [first, second] = [s, t];
          best = { x: f.x, y: f.y, w: a, h: b, turned };
        }
      }
    }
    if (!best) return null;
    const put = best;
    out[i] = { x: put.x, y: put.y, w, h, turned: put.turned };
    const kept: Rect[] = [];
    const cuts: Rect[] = [];
    for (const f of free) {
      const [r, b] = [put.x + put.w, put.y + put.h];
      if (put.x >= f.x + f.w || r <= f.x || put.y >= f.y + f.h || b <= f.y) {
        kept.push(f);
        continue;
      }
      if (put.x > f.x) cuts.push({ ...f, w: put.x - f.x });
      if (r < f.x + f.w) cuts.push({ ...f, x: r, w: f.x + f.w - r });
      if (put.y > f.y) cuts.push({ ...f, h: put.y - f.y });
      if (b < f.y + f.h) cuts.push({ ...f, y: b, h: f.y + f.h - b });
    }
    // Only the new pieces can lie inside another one; the kept ones were clean before.
    free = [
      ...kept,
      ...cuts.filter(
        (c, k) =>
          !kept.some((f) => holds(f, c)) &&
          !cuts.some((o, m) => m !== k && holds(o, c) && (m < k || !holds(c, o))),
      ),
    ];
  }
  return out;
}

const upTo = (v: number) => 2 ** Math.ceil(Math.log2(Math.max(1, v)));

/** Null when they do not fit on a sheet with sides of at most `side`. */
export function pack(sizes: readonly Size[], options: PackOptions): Placed | null {
  const { side, power = false, turn = false } = options;
  if (sizes.length === 0) return { width: 1, height: 1, rects: [] };
  const area = sizes.reduce((sum, s) => sum + s.w * s.h, 0);
  const narrow = Math.max(...sizes.map((s) => (turn ? Math.min(s.w, s.h) : s.w)));
  const least = Math.max(...sizes.map((s) => (turn ? Math.min(s.w, s.h) : s.h)));
  if (narrow > side || least > side || area > side * side) return null;
  const orders = ORDERS.map((by) =>
    sizes.map((_, i) => i).sort((a, b) => by(sizes[a] as Size, sizes[b] as Size) || a - b),
  );
  let best: Placed | null = null;
  const attempt = (bin: Size, orderCount: number, fitCount: number): boolean => {
    for (const order of orders.slice(0, orderCount)) {
      for (const score of FITS.slice(0, fitCount)) {
        const rects = fill(sizes, order, bin, score, turn);
        if (!rects) continue;
        let [width, height] = [0, 0];
        for (const r of rects) {
          width = Math.max(width, r.x + (r.turned ? r.h : r.w));
          height = Math.max(height, r.y + (r.turned ? r.w : r.h));
        }
        if (power) [width, height] = [upTo(width), upTo(height)];
        if (!best || width * height < best.width * best.height) best = { width, height, rects };
        return true;
      }
    }
    return false;
  };
  if (power) {
    const powers: Size[] = [];
    for (let w = upTo(narrow); w <= side; w *= 2) {
      for (let h = upTo(least); h <= side; h *= 2) if (w * h >= area) powers.push({ w, h });
    }
    // Smallest first, and of those with the same area the squarest.
    powers.sort((a, b) => a.w * a.h - b.w * b.h || Math.abs(a.w - a.h) - Math.abs(b.w - b.h));
    for (const bin of powers) if (attempt(bin, 4, 3)) return best;
    return null;
  }
  // Widths around a square, and whole rows of the first sizes. More frames, fewer tries.
  const many = sizes.length;
  const tries = many > 1000 ? 4 : many > 300 ? 10 : 28;
  const root = Math.sqrt(area);
  const widths = new Set<number>();
  for (let i = 0; i < tries; i++) {
    widths.add(Math.round(root * (0.72 + (i / Math.max(1, tries - 1)) * 0.95)));
  }
  const widest = Math.max(...sizes.map((s) => s.w));
  for (const base of new Set([widest, sizes[0]?.w ?? widest])) {
    for (let k = 1; k <= 64 && k * base <= root * 1.7; k++) {
      if (k * base >= root * 0.7) widths.add(k * base);
    }
  }
  const usable = [...new Set([...widths].map((w) => Math.min(side, Math.max(narrow, w))))].sort(
    (a, b) => Math.abs(a - root) - Math.abs(b - root),
  );
  const found = () => best as Placed | null;
  for (const w of usable) {
    // Hardly anything is left to win.
    const now = found();
    if (now && area >= now.width * now.height * 0.985) break;
    const limit = found()
      ? Math.ceil(((found() as Placed).width * (found() as Placed).height) / w) - 1
      : side;
    let h = Math.min(side, limit);
    // Every success asks for less, until nothing better fits this width.
    for (let k = 0; k < 6 && h >= least && w * h >= area; k++) {
      if (!attempt({ w, h }, many > 1000 ? 2 : 4, many > 1000 ? 1 : 3)) break;
      const now = found() as Placed;
      h = Math.min(h - 1, Math.ceil((now.width * now.height) / w) - 1);
    }
  }
  if (!found()) attempt({ w: side, h: side }, 4, 3);
  return found();
}

/** Rows as high as their tallest rectangle: the simple way, kept to compare with. */
export function shelves(sizes: readonly Size[], side: number): Size | null {
  const list = [...sizes].sort((a, b) => b.h - a.h);
  const area = list.reduce((sum, s) => sum + s.w * s.h, 0);
  const width = Math.min(side, Math.max(...list.map((s) => s.w), Math.ceil(Math.sqrt(area))));
  let [x, y, row, used] = [0, 0, 0, 0];
  for (const { w, h } of list) {
    if (x + w > width) [x, y, row] = [0, y + row, 0];
    row = Math.max(row, h);
    x += w;
    used = Math.max(used, x);
  }
  return y + row > side ? null : { w: used, h: y + row };
}
