/**
 * A packed R-tree over boxes, sorted along a Hilbert curve. Built in one go in flat arrays: for
 * drawings it beats a grid (one long wall would fill hundreds of cells, and the cell size has to be
 * guessed) and a tree that is changed box by box (slower to build, looser boxes).
 */
import type { Box } from "./geom.ts";

const FAN = 16;

/** Position of a cell on a Hilbert curve through 65536 × 65536 cells. */
function hilbert(x: number, y: number): number {
  let d = 0;
  for (let s = 32768; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = 65535 - x;
        y = 65535 - y;
      }
      [x, y] = [y, x];
    }
  }
  return d;
}

export class BoxTree {
  readonly size: number;
  /** x0, y0, x1, y1 of every box, level by level, leaves first. */
  private readonly boxes: Float64Array;
  /** For a leaf the number of the item; above, the number of its first child. */
  private readonly items: Uint32Array;
  /** Where each level ends. */
  private readonly levels: number[] = [];

  constructor(boxes: readonly Box[]) {
    const n = boxes.length;
    this.size = n;
    let total = n;
    let level = n;
    this.levels.push(n);
    while (level > 1) {
      level = Math.ceil(level / FAN);
      total += level;
      this.levels.push(total);
    }
    this.boxes = new Float64Array(total * 4);
    this.items = new Uint32Array(total);
    if (n === 0) return;

    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const b of boxes) {
      x0 = Math.min(x0, b.x0);
      y0 = Math.min(y0, b.y0);
      x1 = Math.max(x1, b.x1);
      y1 = Math.max(y1, b.y1);
    }
    const kx = 65535 / (x1 - x0 || 1);
    const ky = 65535 / (y1 - y0 || 1);
    const keys = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const b = boxes[i] as Box;
      keys[i] = hilbert(
        Math.floor(((b.x0 + b.x1) / 2 - x0) * kx),
        Math.floor(((b.y0 + b.y1) / 2 - y0) * ky),
      );
    }
    const order = Uint32Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => (keys[a] as number) - (keys[b] as number),
    );
    let at = 0;
    for (const i of order) {
      const b = boxes[i] as Box;
      this.items[at] = i;
      this.boxes.set([b.x0, b.y0, b.x1, b.y1], at * 4);
      at++;
    }
    let from = 0;
    for (const end of this.levels.slice(0, -1)) {
      for (let first = from; first < end; first += FAN) {
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = first; i < Math.min(first + FAN, end); i++) {
          for (const k of [0, 1]) {
            box[k] = Math.min(box[k] as number, this.boxes[i * 4 + k] as number);
            box[k + 2] = Math.max(box[k + 2] as number, this.boxes[i * 4 + k + 2] as number);
          }
        }
        this.items[at] = first;
        this.boxes.set(box, at * 4);
        at++;
      }
      from = end;
    }
  }

  /** Calls `visit` with the number of every box that touches `q`; stops when it returns false. */
  search(q: Box, visit: (item: number) => boolean | undefined): void {
    if (this.size === 0) return;
    const { boxes, items, levels } = this;
    const stack = [[items.length - 1, levels.length - 1]];
    while (stack.length > 0) {
      const [node, level] = stack.pop() as [number, number];
      const o = node * 4;
      if (
        (boxes[o] as number) > q.x1 ||
        (boxes[o + 1] as number) > q.y1 ||
        (boxes[o + 2] as number) < q.x0 ||
        (boxes[o + 3] as number) < q.y0
      ) {
        continue;
      }
      if (level === 0) {
        if (visit(items[node] as number) === false) return;
        continue;
      }
      const first = items[node] as number;
      const end = Math.min(first + FAN, levels[level - 1] as number);
      for (let i = first; i < end; i++) stack.push([i, level - 1]);
    }
  }

  within(q: Box): number[] {
    const out: number[] = [];
    this.search(q, (i) => void out.push(i));
    return out;
  }
}
