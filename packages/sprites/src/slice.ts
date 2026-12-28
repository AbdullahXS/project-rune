/** Finding the frames on a sheet that has no description. */
import { cut, LIMITS, type Pixels, type Rect, solid } from "./pixels.ts";

export interface Grid {
  w: number;
  h: number;
  /** Before the first cell. */
  edge: number;
  gap: number;
}

/** Cells in reading order. Empty ones are left out if asked. */
export function gridCells(sheet: Pixels, g: Grid, skipEmpty = true): Rect[] {
  const out: Rect[] = [];
  if (g.w < 1 || g.h < 1) return out;
  for (let y = g.edge; y + g.h <= sheet.height; y += g.h + g.gap) {
    for (let x = g.edge; x + g.w <= sheet.width; x += g.w + g.gap) {
      const r = { x, y, w: g.w, h: g.h };
      if (skipEmpty && !solid(cut(sheet, r))) continue;
      if (out.push(r) >= LIMITS.frames) return out;
    }
  }
  return out;
}

/**
 * Cell size from the picture itself: sprites leave some of the borders between cells empty, and
 * of all sizes that divide the sheet, the right one crosses the fewest painted pixels. The largest
 * number of cells wins among sizes that cross none.
 */
export function guessGrid({ width, height, data }: Pixels): Grid | null {
  const columns = new Float64Array(width + 1);
  const rows = new Float64Array(height + 1);
  const seen = (x: number, y: number) => ((data[(y * width + x) * 4 + 3] as number) > 0 ? 1 : 0);
  let painted = 0;
  // A border is crossed where the pixels on both of its sides are painted.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!seen(x, y)) continue;
      painted++;
      if (x > 0 && seen(x - 1, y)) (columns[x] as number)++;
      if (y > 0 && seen(x, y - 1)) (rows[y] as number)++;
    }
  }
  if (painted === 0 || painted === width * height) return null;
  const best = (length: number, across: Float64Array) => {
    const mean = across.reduce((a, b) => a + b, 0) / length;
    let found = length;
    for (let cells = 2; cells <= Math.min(64, length / 4); cells++) {
      if (length % cells) continue;
      const size = length / cells;
      let sum = 0;
      for (let i = 1; i < cells; i++) sum += across[i * size] as number;
      if (sum / (cells - 1) <= mean * 0.02) found = size;
    }
    return found;
  };
  const [w, h] = [best(width, columns), best(height, rows)];
  // One dimension often tells the other: frames in a strip are mostly square.
  return w === width && h === height ? null : { w, h, edge: 0, gap: 0 };
}

/**
 * Every separate shape on a transparent ground, in reading order. Parts closer than `near` pixels
 * belong together, such as a head that floats over its body. Runs of painted pixels are joined
 * with a union-find, in one pass over the picture.
 */
export function findSprites({ width, height, data }: Pixels, near = 1): Rect[] {
  const parent: number[] = [];
  const box: [number, number, number, number][] = [];
  const top = (i: number): number => {
    let k = i;
    while (parent[k] !== k) {
      parent[k] = parent[parent[k] as number] as number;
      k = parent[k] as number;
    }
    return k;
  };
  const join = (a: number, b: number) => {
    const [p, q] = [top(a), top(b)];
    if (p === q) return;
    parent[q] = p;
    const [m, n] = [box[p], box[q]] as [(typeof box)[0], (typeof box)[0]];
    m[0] = Math.min(m[0], n[0]);
    m[1] = Math.min(m[1], n[1]);
    m[2] = Math.max(m[2], n[2]);
    m[3] = Math.max(m[3], n[3]);
  };
  type Run = [number, number, number];
  let above: Run[][] = [];
  for (let y = 0; y < height; y++) {
    const runs: Run[] = [];
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue;
      const start = x;
      while (x + 1 < width && data[(y * width + x + 1) * 4 + 3]) x++;
      const last = runs.at(-1);
      if (last && start - last[1] <= near) {
        last[1] = x;
        (box[last[2]] as (typeof box)[0])[2] = x;
      } else {
        const id = parent.length;
        parent.push(id);
        box.push([start, y, x, y]);
        runs.push([start, x, id]);
      }
    }
    for (const older of above) {
      let k = 0;
      for (const [a, b, id] of runs) {
        while (k < older.length && (older[k] as Run)[1] < a - near) k++;
        for (let m = k; m < older.length && (older[m] as Run)[0] <= b + near; m++) {
          join((older[m] as Run)[2], id);
        }
      }
    }
    above = [runs, ...above].slice(0, Math.max(1, near));
  }
  const found = box.flatMap(([a, b, c, d], i) =>
    parent[i] === i ? [{ x: a, y: b, w: c - a + 1, h: d - b + 1 }] : [],
  );
  if (found.length > LIMITS.frames) throw new Error("There are too many separate parts.");
  // Rows first: a sprite belongs to a row if its middle lies in it.
  found.sort((a, b) => a.y - b.y);
  const out: Rect[] = [];
  while (found.length > 0) {
    const first = found[0] as Rect;
    const row = found.filter((r) => r.y + r.h / 2 < first.y + first.h);
    if (!row.includes(first)) row.push(first);
    out.push(...row.sort((a, b) => a.x - b.x));
    for (const r of row) found.splice(found.indexOf(r), 1);
  }
  return out;
}
