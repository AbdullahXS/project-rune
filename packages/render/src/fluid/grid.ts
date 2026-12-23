/** The sizes a flow is worked out in. All of it follows from the document, never from the device. */

export interface FluidGrid {
  /** Cells across and down. */
  cols: number;
  rows: number;
  /** Side of a square cell in layer pixels. */
  cell: number;
}

/** `detail` cells along the longer side; the shorter side may end within its last cell. */
export function fluidGrid(width: number, height: number, detail: number): FluidGrid {
  const cell = Math.max(width, height) / detail;
  const count = (side: number) => Math.max(2, Math.ceil(side / cell - 1e-6));
  return { cols: count(width), rows: count(height), cell };
}

/** The grids of the pressure solver, the finest first, each half the one before. */
export function pressureLevels(cols: number, rows: number): [number, number][] {
  const levels: [number, number][] = [[cols, rows]];
  let [w, h] = [cols, rows];
  while (Math.min(w, h) > 4 && Math.max(w, h) > 8) {
    [w, h] = [Math.ceil(w / 2), Math.ceil(h / 2)];
    levels.push([w, h]);
  }
  return levels;
}

/**
 * How strongly the open edges (left, top, right, bottom) hold on a grid of the solver `level`
 * halvings down: its cell width over the way from its outermost cell to where the pressure is 0,
 * half a fine cell beyond the finest grid.
 */
export function openEdges(cols: number, rows: number, level: number): number[] {
  const wide = 2 ** level;
  const near = wide / (wide / 2 + 0.5);
  const far = (count: number) => {
    const last = (Math.ceil(count / wide) - 0.5) * wide;
    return wide / Math.max(1, count + 0.5 - last);
  };
  return [near, near, far(cols), far(rows)];
}

/** The latest step not after `target` that a state is at hand for; 0 needs none. */
export function nearestStep(target: number, steps: Iterable<number>): number {
  let best = 0;
  for (const n of steps) if (n <= target && n > best) best = n;
  return best;
}

/**
 * Which kept states to drop so that those left lie twice as far apart. A flow worked out from a
 * kept state is the same bit for bit, so this only costs time.
 */
export function thinned(steps: Iterable<number>, interval: number): number[] {
  return [...steps].filter((n) => n % (interval * 2) !== 0);
}
