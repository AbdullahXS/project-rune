/** Selecting by colour, and along edges. */
import {
  fromPixels,
  intersect,
  type Rect,
  type Surface,
  TILE,
  tileRect,
  tilesIn,
} from "../surface.ts";
import type { Point } from "../transform.ts";

/** RGBA of the whole tile at a position, as the tool should see it. */
export type ReadTile = (tx: number, ty: number) => Uint8ClampedArray;

/**
 * Pixels whose channels all lie within `tolerance` (0 to 255) of the one clicked, either joined to
 * it or anywhere. Only tiles the fill reaches are read.
 */
export function wand(
  read: ReadTile,
  size: { width: number; height: number },
  at: Point,
  tolerance: number,
  contiguous: boolean,
): Surface {
  const { width, height } = size;
  const x0 = Math.floor(at.x);
  const y0 = Math.floor(at.y);
  const all: Rect = { x: 0, y: 0, width, height };
  // 0 unread, 1 different, 2 alike, 3 selected.
  const state = new Uint8Array(width * height);
  const seen = new Uint8Array(Math.ceil(width / TILE) * Math.ceil(height / TILE));
  const across = Math.ceil(width / TILE);
  const first = read(Math.floor(x0 / TILE), Math.floor(y0 / TILE));
  const s = ((y0 % TILE) * TILE + (x0 % TILE)) * 4;
  const [r, g, b, a] = [first[s], first[s + 1], first[s + 2], first[s + 3]] as [
    number,
    number,
    number,
    number,
  ];
  const load = (tx: number, ty: number) => {
    seen[ty * across + tx] = 1;
    const px = read(tx, ty);
    const part = intersect(tileRect(tx, ty), all);
    for (let y = 0; y < part.height; y++) {
      let i = y * TILE * 4;
      let o = (part.y + y) * width + part.x;
      for (let x = 0; x < part.width; x++, i += 4, o++) {
        const pa = px[i + 3] as number;
        const alike =
          Math.abs(pa - a) <= tolerance &&
          // Where there is nothing there is no colour to compare.
          (pa === 0 ||
            a === 0 ||
            (Math.abs((px[i] as number) - r) <= tolerance &&
              Math.abs((px[i + 1] as number) - g) <= tolerance &&
              Math.abs((px[i + 2] as number) - b) <= tolerance));
        state[o] = alike ? 2 : 1;
      }
    }
  };
  const alike = (x: number, y: number) => {
    const o = y * width + x;
    if (!state[o]) load(Math.floor(x / TILE), Math.floor(y / TILE));
    return state[o] === 2;
  };
  if (!contiguous) {
    for (const [tx, ty] of tilesIn(all)) load(tx, ty);
  } else {
    const stack = [y0 * width + x0];
    while (stack.length) {
      const o = stack.pop() as number;
      const y = Math.floor(o / width);
      let x = o - y * width;
      if (!alike(x, y)) continue;
      while (x > 0 && alike(x - 1, y)) x--;
      let up = false;
      let down = false;
      for (; x < width && alike(x, y); x++) {
        state[y * width + x] = 3;
        const u = y > 0 && alike(x, y - 1);
        if (u && !up) stack.push((y - 1) * width + x);
        up = u;
        const d = y + 1 < height && alike(x, y + 1);
        if (d && !down) stack.push((y + 1) * width + x);
        down = d;
      }
    }
  }
  const want = contiguous ? 3 : 2;
  const out = new Uint8ClampedArray(state.buffer);
  for (let i = 0; i < out.length; i++) out[i] = out[i] === want ? 255 : 0;
  return fromPixels(out, all, 1);
}

/** Every pixel near one of the colours; the further away, the less it is selected. */
export function colourRange(
  read: ReadTile,
  size: { width: number; height: number },
  colours: readonly (readonly [number, number, number])[],
  tolerance: number,
): Surface {
  const all: Rect = { x: 0, y: 0, ...size };
  const out = new Uint8ClampedArray(size.width * size.height);
  const reach = Math.max(1, tolerance * 1.5);
  for (const [tx, ty] of tilesIn(all)) {
    const px = read(tx, ty);
    const part = intersect(tileRect(tx, ty), all);
    for (let y = 0; y < part.height; y++) {
      for (let x = 0; x < part.width; x++) {
        const i = (y * TILE + x) * 4;
        let best = Number.POSITIVE_INFINITY;
        for (const [r, g, b] of colours) {
          const d = Math.hypot(
            (px[i] as number) - r,
            (px[i + 1] as number) - g,
            (px[i + 2] as number) - b,
          );
          if (d < best) best = d;
        }
        // Whole up to half the reach, then fading.
        const v = Math.max(0, Math.min(1, 2 - (2 * best) / reach));
        out[(part.y + y) * size.width + part.x + x] = (v * (px[i + 3] as number) * 255) / 255;
      }
    }
  }
  return fromPixels(out, all, 1);
}

/**
 * The path between two points that follows the strongest edges ("intelligent scissors": the
 * cheapest way through a map where edges cost little). `rgba` is the area both points lie in.
 */
export function wire(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  from: Point,
  to: Point,
): Point[] {
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) {
    light[i] =
      (rgba[i * 4] as number) * 0.3 +
      (rgba[i * 4 + 1] as number) * 0.59 +
      (rgba[i * 4 + 2] as number) * 0.11;
  }
  const edge = new Float32Array(width * height);
  let most = 1;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = (o: number) => light[i + o] as number;
      const gx = v(1 - width) + 2 * v(1) + v(1 + width) - v(-1 - width) - 2 * v(-1) - v(width - 1);
      const gy =
        v(width - 1) + 2 * v(width) + v(width + 1) - v(-width - 1) - 2 * v(-width) - v(1 - width);
      const g = Math.hypot(gx, gy);
      edge[i] = g;
      if (g > most) most = g;
    }
  }
  const at = (p: Point) =>
    Math.max(0, Math.min(height - 1, Math.floor(p.y))) * width +
    Math.max(0, Math.min(width - 1, Math.floor(p.x)));
  const start = at(from);
  const goal = at(to);
  const cost = new Float32Array(width * height).fill(Number.POSITIVE_INFINITY);
  const came = new Int32Array(width * height).fill(-1);
  const done = new Uint8Array(width * height);
  // Costs are small whole numbers, so a ring of buckets serves as the queue.
  const RING = 256;
  const buckets: number[][] = Array.from({ length: RING }, () => []);
  cost[start] = 0;
  (buckets[0] as number[]).push(start);
  let waiting = 1;
  for (let b = 0; waiting > 0; b++) {
    const bucket = buckets[b % RING] as number[];
    while (bucket.length) {
      const i = bucket.pop() as number;
      waiting--;
      if (done[i]) continue;
      done[i] = 1;
      if (i === goal) {
        waiting = 0;
        break;
      }
      const x = i % width;
      const y = (i - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (done[n]) continue;
          const g = Math.sqrt((edge[n] as number) / most);
          const step = Math.max(1, Math.round((2 + 98 * (1 - g)) * (dx && dy ? Math.SQRT2 : 1)));
          const c = (cost[i] as number) + step;
          if (c >= (cost[n] as number)) continue;
          cost[n] = c;
          came[n] = i;
          (buckets[c % RING] as number[]).push(n);
          waiting++;
        }
      }
    }
  }
  const path: Point[] = [];
  for (let i = goal; i >= 0; i = came[i] as number) {
    path.push({ x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 });
    if (i === start) break;
  }
  return path.reverse();
}
