/**
 * Places flat pieces of any outline in a square, close together and turned by quarter turns.
 *
 * Pieces are drawn on a fine grid, grown by half the gap, and put where they end lowest, largest
 * first. Free places are found by jumping past whatever is in the way instead of trying every cell,
 * so hollows of large pieces are filled by small ones at little cost.
 */
export interface Piece {
  /** Two numbers per point. */
  uv: Float64Array;
  triangles: ArrayLike<number>;
}
export interface Packing {
  /** Places in the square from 0 to 1, for every piece. */
  uv: Float64Array[];
  /** How much of the square the pieces cover. */
  filled: number;
}

interface Turned {
  /** The piece in its own axes, turned, from 0 on. */
  uv: Float64Array;
  width: number;
  height: number;
}
/** Runs of cells: row, first and last column. */
interface Mask {
  spans: Int32Array;
  width: number;
  height: number;
}

export function areaOf({ uv, triangles }: Piece): number {
  let sum = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t]! * 2, triangles[t + 1]! * 2, triangles[t + 2]! * 2];
    sum +=
      ((uv[b]! - uv[a]!) * (uv[c + 1]! - uv[a + 1]!) -
        (uv[b + 1]! - uv[a + 1]!) * (uv[c]! - uv[a]!)) /
      2;
  }
  return Math.abs(sum);
}

const turnBy = (uv: Float64Array, angle: number): Turned => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const out = new Float64Array(uv.length);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < uv.length; i += 2) {
    const [x, y] = [uv[i]! * c - uv[i + 1]! * s, uv[i]! * s + uv[i + 1]! * c];
    out[i] = x;
    out[i + 1] = y;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  for (let i = 0; i < out.length; i += 2) {
    out[i]! -= x0;
    out[i + 1]! -= y0;
  }
  return { uv: out, width: x1 - x0, height: y1 - y0 };
};

/** The points around everything, anticlockwise. */
function hull(uv: Float64Array): [number, number][] {
  const p = Array.from({ length: uv.length / 2 }, (_, i): [number, number] => [
    uv[i * 2]!,
    uv[i * 2 + 1]!,
  ]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2]!, out[out.length - 1]!];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}

/** Turned so that the box around it is as small as possible, and lying down. */
export function upright(uv: Float64Array): Turned {
  const ring = hull(uv);
  let best = turnBy(uv, 0);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [px, py] of ring) {
      const [x, y] = [px * c - py * s, px * s + py * c];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if ((x1 - x0) * (y1 - y0) < best.width * best.height * (1 - 1e-9)) best = turnBy(uv, angle);
  });
  return best.height > best.width ? turnBy(best.uv, -Math.PI / 2) : best;
}

/** Every cell a piece touches, and `gap` cells around it. */
function drawn(
  { uv, width, height }: Turned,
  triangles: ArrayLike<number>,
  cell: number,
  gap: number,
): Mask {
  const w = Math.floor(width / cell) + 1 + gap * 2;
  const h = Math.floor(height / cell) + 1 + gap * 2;
  const cells = new Uint8Array(w * h);
  for (let t = 0; t < triangles.length; t += 3) {
    const p = [0, 1, 2].map((k) => {
      const i = triangles[t + k]! * 2;
      return [uv[i]! / cell, uv[i + 1]! / cell] as const;
    });
    const top = Math.max(p[0]![1], p[1]![1], p[2]![1]);
    for (let y = Math.floor(Math.min(p[0]![1], p[1]![1], p[2]![1])); y <= top; y++) {
      // How far the triangle reaches within this row.
      let [x0, x1] = [Infinity, -Infinity];
      for (let k = 0; k < 3; k++) {
        const [a, b] = [p[k]!, p[(k + 1) % 3]!];
        const [low, high] = a[1] < b[1] ? [a, b] : [b, a];
        if (high[1] < y || low[1] > y + 1) continue;
        const at = (v: number) =>
          high[1] === low[1]
            ? low[0]
            : low[0] + ((high[0] - low[0]) * (v - low[1])) / (high[1] - low[1]);
        const ends = [at(Math.max(low[1], y)), at(Math.min(high[1], y + 1))];
        if (high[1] === low[1]) ends.push(high[0]);
        x0 = Math.min(x0, ...ends);
        x1 = Math.max(x1, ...ends);
      }
      if (x1 < x0) continue;
      const row = (y + gap) * w + gap;
      cells.fill(1, row + Math.floor(x0), row + Math.floor(x1) + 1);
    }
  }
  const spans: number[] = [];
  const grown = new Uint8Array(w);
  for (let y = 0; y < h; y++) {
    grown.fill(0);
    for (let k = Math.max(0, y - gap); k <= Math.min(h - 1, y + gap); k++) {
      for (let x = 0; x < w; x++) if (cells[k * w + x]) grown[x] = 1;
    }
    let from = -1;
    let last = -Infinity;
    for (let x = 0; x < w; x++) {
      if (!grown[x]) continue;
      if (x - last > 2 * gap + 1) {
        if (from >= 0) spans.push(y, Math.max(0, from - gap), Math.min(w - 1, last + gap));
        from = x;
      }
      last = x;
    }
    if (from >= 0) spans.push(y, Math.max(0, from - gap), Math.min(w - 1, last + gap));
  }
  return { spans: Int32Array.from(spans), width: w, height: h };
}

/** For every cell of a row the last one taken at or before it. */
class Board {
  private readonly rows: Int32Array[] = [];
  readonly width: number;
  height = 0;
  constructor(width: number) {
    this.width = width;
  }
  private row(y: number): Int32Array {
    while (this.rows.length <= y) this.rows.push(new Int32Array(this.width).fill(-1));
    return this.rows[y]!;
  }
  /** The first free column in a row for a piece, or -1. */
  fit({ spans, width }: Mask, y: number): number {
    const last = this.width - width;
    let x = 0;
    for (let i = 0; i < spans.length && x <= last; ) {
      const row = this.rows[y + spans[i]!];
      const taken = row ? row[x + spans[i + 2]!]! : -1;
      if (taken >= x + spans[i + 1]!) {
        x = taken - spans[i + 1]! + 1;
        i = 0;
      } else i += 3;
    }
    return x <= last ? x : -1;
  }
  put({ spans, height }: Mask, x: number, y: number) {
    for (let i = 0; i < spans.length; i += 3) {
      const row = this.row(y + spans[i]!);
      const [from, to] = [x + spans[i + 1]!, x + spans[i + 2]!];
      for (let c = from; c <= to; c++) row[c] = c;
      for (let c = to + 1; c < this.width && row[c]! < to; c++) row[c] = to;
    }
    this.height = Math.max(this.height, y + height);
  }
}

export interface PackOptions {
  /** Room between pieces, as a share of the square's side. */
  gap?: number;
  stop?: () => boolean;
}

export function pack(pieces: readonly Piece[], { gap = 1 / 256, stop }: PackOptions = {}): Packing {
  if (!pieces.length) return { uv: [], filled: 0 };
  const areas = pieces.map(areaOf);
  const total = areas.reduce((a, b) => a + b, 0);
  const lying = pieces.map((p) => upright(p.uv));
  const longest = Math.max(...lying.map((p) => p.width));
  // Cells fine enough that the smallest pieces of a crowd are still more than a cell.
  const cells = Math.min(2048, Math.max(512, Math.ceil(Math.sqrt(pieces.length) * 32)));
  const by = (size: (i: number) => number) =>
    pieces.map((_, i) => i).sort((a, b) => size(b) - size(a) || areas[b]! - areas[a]!);
  const tall = by((i) => lying[i]!.height);
  const orders = [tall, tall, by((i) => areas[i]!), by((i) => lying[i]!.width + lying[i]!.height)];
  // Half on either side, and at the edge of the square.
  const half = Math.max(1, Math.ceil((gap * cells) / 2));

  let best: { at: { x: number; y: number; turned: Turned }[]; side: number; cell: number } | null =
    null;
  // As wide as it will come out high: each try learns that from the one before.
  let fill = 0.75;
  for (const order of pieces.length > 1000 ? [tall] : orders) {
    if (best && stop?.()) break;
    const width = Math.max(Math.sqrt(total / fill), longest) || 1;
    const cell = width / (cells - 2 * half - 1);
    const board = new Board(cells);
    const at: { x: number; y: number; turned: Turned }[] = [];
    // Smaller pieces rarely fit below where the last ones of their size went in.
    let floor = 0;
    for (const i of order) {
      let found: { x: number; y: number; turned: Turned; mask: Mask } | null = null;
      for (let quarter = 0; quarter < 4; quarter++) {
        const turned = quarter ? turnBy(lying[i]!.uv, (quarter * Math.PI) / 2) : lying[i]!;
        const mask = drawn(turned, pieces[i]!.triangles, cell, half);
        if (mask.width > cells) continue;
        for (let y = floor; ; y++) {
          if (found && y + mask.height >= found.y + found.mask.height) break;
          const x = board.fit(mask, y);
          if (x < 0) continue;
          found = { x, y, turned, mask };
          break;
        }
      }
      if (!found) break;
      board.put(found.mask, found.x, found.y);
      at[i] = found;
      if (pieces.length > 300) floor = Math.max(floor, found.y - 64);
    }
    if (order.some((i) => !at[i])) {
      fill *= 0.8;
      continue;
    }
    fill = total / (width * board.height * cell);
    const side = Math.max(board.height, cells);
    if (!best || side * cell < best.side * best.cell) best = { at, side, cell };
  }
  if (!best) throw new Error("pack: a piece is wider than the square made for it");
  const { at, side, cell } = best;
  const whole = side * cell;
  return {
    uv: at.map(({ x, y, turned }) => {
      const out = new Float64Array(turned.uv.length);
      for (let k = 0; k < out.length; k += 2) {
        out[k] = ((x + half) * cell + turned.uv[k]!) / whole;
        out[k + 1] = ((y + half) * cell + turned.uv[k + 1]!) / whole;
      }
      return out;
    }),
    filled: total / whole ** 2,
  };
}

/** Whether a flat piece lies over itself: seen on a grid, away from the borders of triangles. */
export function overlaps({ uv, triangles }: Piece, cells = 256): boolean {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < uv.length; i += 2) {
    x0 = Math.min(x0, uv[i]!);
    x1 = Math.max(x1, uv[i]!);
    y0 = Math.min(y0, uv[i + 1]!);
    y1 = Math.max(y1, uv[i + 1]!);
  }
  const k = cells / Math.max(x1 - x0, y1 - y0, 1e-300);
  const hit = new Uint8Array(cells * cells);
  let twice = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((c) => {
      const i = triangles[t + c]! * 2;
      return [(uv[i]! - x0) * k, (uv[i + 1]! - y0) * k];
    }) as [number, number, number, number, number, number];
    const whole = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!(whole > 0)) continue;
    const inside = 1e-6 * whole;
    for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy) && y < cells; y++) {
      for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx) && x < cells; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) <= inside) continue;
        if ((cx - bx) * (py - by) - (cy - by) * (px - bx) <= inside) continue;
        if ((ax - cx) * (py - cy) - (ay - cy) * (px - cx) <= inside) continue;
        if (hit[y * cells + x]) twice++;
        hit[y * cells + x] = 1;
      }
    }
  }
  return twice > 0;
}
