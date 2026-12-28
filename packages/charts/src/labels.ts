/** Finding room for labels: names beside line ends, and numbers around points. */
import type { Box } from "./context.ts";

/**
 * Places as near to `wanted` (ascending) as `gap` between neighbours allows, inside `low` to
 * `high`. The sum of squared distances is the smallest possible: with the gaps taken off, it is an
 * isotonic regression, solved exactly by pooling neighbours that are out of order.
 */
export function spread(wanted: readonly number[], gap: number, low: number, high: number) {
  const room = high - low;
  const between = Math.min(gap, wanted.length > 1 ? room / (wanted.length - 1) : gap);
  const pools: { sum: number; count: number }[] = [];
  wanted.forEach((v, i) => {
    pools.push({ sum: v - i * between, count: 1 });
    for (let k = pools.length - 1; k > 0; k--) {
      const [a, b] = [pools[k - 1], pools[k]] as [(typeof pools)[0], (typeof pools)[0]];
      if (a.sum / a.count <= b.sum / b.count) break;
      a.sum += b.sum;
      a.count += b.count;
      pools.pop();
    }
  });
  const end = high - (wanted.length - 1) * between;
  return pools
    .flatMap(({ sum, count }) => Array<number>(count).fill(sum / count))
    .map((v, i) => Math.min(end, Math.max(low, v)) + i * between);
}

/** Boxes by the squares they touch, so that only near ones are compared. */
class Near {
  private readonly cells = new Map<string, Set<number>>();
  private readonly size: number;
  constructor(size: number) {
    this.size = Math.max(1, size);
  }
  private *keys(b: Box) {
    const s = this.size;
    for (let x = Math.floor(b.x / s); x <= (b.x + b.w) / s; x++) {
      for (let y = Math.floor(b.y / s); y <= (b.y + b.h) / s; y++) yield `${x}:${y}`;
    }
  }
  add(id: number, b: Box) {
    for (const key of this.keys(b)) {
      const cell = this.cells.get(key);
      if (cell) cell.add(id);
      else this.cells.set(key, new Set([id]));
    }
  }
  remove(id: number, b: Box) {
    for (const key of this.keys(b)) this.cells.get(key)?.delete(id);
  }
  around(b: Box): Set<number> {
    const out = new Set<number>();
    for (const key of this.keys(b)) for (const id of this.cells.get(key) ?? []) out.add(id);
    return out;
  }
}

export const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

type Segment = readonly [number, number, number, number];
/** Whether a line passes through a box (Liang and Barsky). */
export function crosses([x0, y0, x1, y1]: Segment, b: Box): boolean {
  let [from, to] = [0, 1];
  const [dx, dy] = [x1 - x0, y1 - y0];
  for (const [p, q] of [
    [-dx, x0 - b.x],
    [dx, b.x + b.w - x0],
    [-dy, y0 - b.y],
    [dy, b.y + b.h - y0],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  return from < to;
}

/**
 * Chooses a place for each label from its own list, best first. A label with no free place moves
 * others out of the way when they have another place to go, as in the search for a largest
 * matching; so far more labels fit than when each one keeps the first place it takes. Places on
 * `boxes` are never used, places on `lines` only when there is no other. Null: left out.
 */
export function placeLabels(
  options: readonly (readonly Box[])[],
  boxes: readonly Box[] = [],
  lines: readonly Segment[] = [],
): (Box | null)[] {
  const all = options.flat();
  const typical = all.length ? all.reduce((sum, b) => sum + b.w + b.h, 0) / all.length : 1;
  const fixed = new Near(typical);
  boxes.forEach((b, i) => {
    fixed.add(i, b);
  });
  const drawn = new Near(typical);
  lines.forEach((l, i) => {
    // Long lines go in by pieces, or their boxes would cover everything.
    const steps = Math.max(1, Math.ceil(Math.hypot(l[2] - l[0], l[3] - l[1]) / typical));
    for (let k = 0; k < steps; k++) {
      const [x0, y0] = [l[0] + ((l[2] - l[0]) * k) / steps, l[1] + ((l[3] - l[1]) * k) / steps];
      const [x1, y1] = [x0 + (l[2] - l[0]) / steps, y0 + (l[3] - l[1]) / steps];
      drawn.add(i, {
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w: Math.abs(x1 - x0),
        h: Math.abs(y1 - y0),
      });
    }
  });
  const usable = options.map((list) => {
    const free = list.filter((b) => ![...fixed.around(b)].some((i) => overlap(b, boxes[i] as Box)));
    const clear = free.filter(
      (b) => ![...drawn.around(b)].some((i) => crosses(lines[i] as Segment, b)),
    );
    return [...clear, ...free.filter((b) => !clear.includes(b))];
  });
  const placed: (Box | null)[] = options.map(() => null);
  const taken = new Near(typical);
  const put = (i: number, b: Box) => {
    placed[i] = b;
    taken.add(i, b);
  };
  const lift = (i: number) => {
    const b = placed[i];
    if (b) taken.remove(i, b);
    placed[i] = null;
  };
  const blockers = (i: number, b: Box) =>
    [...taken.around(b)].filter((k) => k !== i && overlap(b, placed[k] as Box));
  const settle = (i: number, seen: Set<number>, depth: number): boolean => {
    const list = usable[i] as Box[];
    const tries = list.map((b) => ({ b, by: blockers(i, b) }));
    const free = tries.find((t) => t.by.length === 0);
    if (free) {
      put(i, free.b);
      return true;
    }
    if (depth === 0) return false;
    for (const { b, by } of tries) {
      const other = by[0] as number;
      if (by.length > 1 || seen.has(other)) continue;
      const old = placed[other] as Box;
      lift(other);
      put(i, b);
      seen.add(other);
      if (settle(other, seen, depth - 1)) return true;
      lift(i);
      put(other, old);
    }
    return false;
  };
  // Those with the fewest places choose first.
  const order = options.map((_, i) => i);
  order.sort((a, b) => (usable[a] as Box[]).length - (usable[b] as Box[]).length || a - b);
  for (const i of order) settle(i, new Set([i]), 6);
  return placed;
}
