/** Equal gaps between neighbours: snapping to them, showing them and changing them together. */
import type { Distance } from "./measure.ts";
import type { Rect } from "./rect.ts";

type Axis = "x" | "y";
const SIZE = { x: "w", y: "h" } as const;
const CROSS = { x: "y", y: "x" } as const;

const end = (r: Rect, axis: Axis) => r[axis] + r[SIZE[axis]];
const overlaps = (a: Rect, b: Rect, axis: Axis) => a[axis] < end(b, axis) && b[axis] < end(a, axis);

/** The free space between two neighbours, as a line through the part they share. */
function gapLine(a: Rect, b: Rect, axis: Axis): Distance {
  const cross = CROSS[axis];
  const from = Math.max(a[cross], b[cross]);
  const to = Math.min(end(a, cross), end(b, cross));
  const middle = (from + to) / 2;
  const at = { [axis]: end(a, axis), [cross]: middle } as unknown as { x: number; y: number };
  return { axis, ...at, length: b[axis] - end(a, axis) };
}

export interface SpacingSnap {
  delta: number;
  hints: Distance[];
}

/**
 * The smallest shift along `axis` that gives the moving box the same gap as its neighbours have:
 * between two of them, or carrying on a row.
 */
export function snapSpacing(
  moving: Rect,
  others: readonly Rect[],
  axis: Axis,
  distance: number,
): SpacingSnap | null {
  const row = others
    .filter((r) => overlaps(r, moving, CROSS[axis]))
    .sort((a, b) => a[axis] - b[axis]);
  const size = moving[SIZE[axis]];
  const middle = moving[axis] + size / 2;
  const before = row.filter((r) => r[axis] + r[SIZE[axis]] / 2 < middle);
  const after = row.filter((r) => r[axis] + r[SIZE[axis]] / 2 >= middle);
  const left = before.at(-1);
  const right = after[0];
  const options: { start: number; pair?: [Rect, Rect] }[] = [];
  if (left && right) {
    const gap = (right[axis] - end(left, axis) - size) / 2;
    if (gap > 0) options.push({ start: end(left, axis) + gap });
  }
  const further = before.at(-2);
  if (left && further) {
    const gap = left[axis] - end(further, axis);
    if (gap > 0) options.push({ start: end(left, axis) + gap, pair: [further, left] });
  }
  const next = after[1];
  if (right && next) {
    const gap = next[axis] - end(right, axis);
    if (gap > 0) options.push({ start: right[axis] - gap - size, pair: [right, next] });
  }
  let best: (typeof options)[number] | null = null;
  for (const option of options) {
    const d = Math.abs(option.start - moving[axis]);
    if (d <= distance && (!best || d < Math.abs(best.start - moving[axis]))) best = option;
  }
  if (!best) return null;
  const placed = { ...moving, [axis]: best.start };
  const gap = best.pair ? best.pair[1][axis] - end(best.pair[0], axis) : null;
  const near = (g: number) => gap === null || Math.abs(g - gap) < 1;
  const hints: Distance[] = [];
  if (best.pair) hints.push(gapLine(best.pair[0], best.pair[1], axis));
  if (left && near(placed[axis] - end(left, axis))) hints.push(gapLine(left, placed, axis));
  if (right && near(right[axis] - end(placed, axis))) hints.push(gapLine(placed, right, axis));
  return { delta: best.start - moving[axis], hints };
}

export interface Row {
  axis: Axis;
  /** Indexes of the boxes from first to last. */
  order: number[];
  gaps: Distance[];
  /** The shared gap, or null when the gaps differ. */
  gap: number | null;
}

/** The boxes as one row or column: they follow each other without overlapping. */
export function rowOf(rects: readonly Rect[]): Row | null {
  if (rects.length < 2) return null;
  for (const axis of ["x", "y"] as const) {
    const order = rects.map((_, i) => i).sort((a, b) => rects[a]![axis] - rects[b]![axis]);
    const pairs = order.slice(1).map((n, i) => [rects[order[i]!]!, rects[n]!] as const);
    if (!pairs.every(([a, b]) => b[axis] >= end(a, axis) - 0.5 && overlaps(a, b, CROSS[axis]))) {
      continue;
    }
    const gaps = pairs.map(([a, b]) => gapLine(a, b, axis));
    const first = gaps[0]!.length;
    const equal = gaps.every((g) => Math.abs(g.length - first) <= 1);
    return { axis, order, gaps, gap: equal ? Math.round(first) : null };
  }
  return null;
}

/** Where every box starts along the row when all gaps become `gap`; the first stays put. */
export function spaced(rects: readonly Rect[], row: Row, gap: number): number[] {
  const out: number[] = rects.map(() => 0);
  let at = rects[row.order[0]!]![row.axis];
  for (const i of row.order) {
    out[i] = at;
    at += rects[i]![SIZE[row.axis]] + gap;
  }
  return out;
}
