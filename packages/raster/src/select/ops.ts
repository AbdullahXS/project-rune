/** Changes to selections and masks. Work goes block by block, so a large picture needs little memory. */
import { gaussian } from "../filters/blur.ts";
import {
  blank,
  grow,
  intersect,
  plainTile,
  type Rect,
  readRect,
  type Surface,
  TILE,
  type Tile,
  tileAt,
  tileKey,
  tileRect,
  tilesIn,
  Writer,
} from "../surface.ts";

export type Combine = "replace" | "add" | "subtract" | "intersect";

export function combine(a: Surface | null, b: Surface, how: Combine): Surface {
  if (!a || how === "replace") return how === "subtract" || how === "intersect" ? blank(1) : b;
  const tiles = new Map<number, Tile>();
  for (const key of new Set([...a.tiles.keys(), ...b.tiles.keys()])) {
    const p = a.tiles.get(key);
    const q = b.tiles.get(key);
    if (!q) {
      if (p && how !== "intersect") tiles.set(key, p);
      continue;
    }
    if (!p) {
      if (how === "add") tiles.set(key, q);
      continue;
    }
    const out = new Uint8ClampedArray(p.length);
    for (let i = 0; i < out.length; i++) {
      const x = p[i] as number;
      const y = q[i] as number;
      out[i] =
        how === "add" ? Math.max(x, y) : how === "subtract" ? Math.min(x, 255 - y) : Math.min(x, y);
    }
    tiles.set(key, out);
  }
  return tidy({ channels: 1, fill: 0, tiles });
}

/** Even tiles are shared and empty ones dropped. */
function tidy(s: Surface): Surface {
  const tiles = new Map<number, Tile>();
  for (const [key, tile] of s.tiles) {
    const first = tile[0] as number;
    if (tile.every((v) => v === first)) {
      if (first !== s.fill) tiles.set(key, plainTile(first));
    } else tiles.set(key, tile);
  }
  return { ...s, tiles };
}

export function everything(within: Rect): Surface {
  return invert(blank(1), within);
}

/** Selected becomes unselected, inside the picture. */
export function invert(s: Surface, within: Rect): Surface {
  const writer = new Writer(blank(1));
  for (const [tx, ty] of tilesIn(within)) {
    const part = intersect(tileRect(tx, ty), within);
    const tile = s.tiles.get(tileKey(tx, ty));
    if (!tile && part.width === TILE && part.height === TILE) {
      writer.put(tx, ty, s.fill === 255 ? null : plainTile(255 - s.fill));
      continue;
    }
    const px = readRect(s, part);
    for (let i = 0; i < px.length; i++) px[i] = 255 - (px[i] as number);
    writer.write(part, px);
  }
  return tidy(writer.done());
}

/** The same values with nothing outside `within`. */
export const cropTo = (s: Surface, within: Rect): Surface => invert(invert(s, within), within);

const BLOCK = 2;
/**
 * Gives `change` each block with `pad` pixels around it. Blocks that are even all the way through
 * are passed on as they are.
 */
export function blockwise(
  s: Surface,
  within: Rect,
  pad: number,
  change: (px: Uint8ClampedArray, area: Rect) => Uint8ClampedArray,
): Surface {
  const writer = new Writer(blank(1, s.fill));
  const side = TILE * BLOCK;
  const blocks = new Set<string>();
  for (const [tx, ty] of tilesIn(within)) {
    blocks.add(`${Math.floor(tx / BLOCK)}:${Math.floor(ty / BLOCK)}`);
  }
  for (const name of blocks) {
    const [bx, by] = name.split(":").map(Number) as [number, number];
    const block = intersect({ x: bx * side, y: by * side, width: side, height: side }, within);
    // Past the picture's edge the edge repeats, so nothing fades there.
    const area = intersect(grow(block, pad), within);
    const px = readRect(s, area);
    const first = px[0] as number;
    if (px.every((v) => v === first)) {
      if (first !== s.fill) {
        for (const [tx, ty] of tilesIn(block)) {
          const part = intersect(tileRect(tx, ty), block);
          if (part.width === TILE && part.height === TILE) writer.put(tx, ty, plainTile(first));
          else writer.write(part, new Uint8ClampedArray(part.width * part.height).fill(first));
        }
      }
      continue;
    }
    const made = change(px, area);
    const out = new Uint8ClampedArray(block.width * block.height);
    for (let y = 0; y < block.height; y++) {
      const from = (block.y - area.y + y) * area.width + block.x - area.x;
      out.set(made.subarray(from, from + block.width), y * block.width);
    }
    writer.write(block, out);
  }
  return tidy(writer.done());
}

function soft(px: Uint8ClampedArray, area: Rect, sigma: number): Float32Array {
  const f = Float32Array.from(px, (v) => v / 255);
  gaussian(f, area.width, area.height, sigma, 1);
  return f;
}

export function feather(s: Surface, within: Rect, radius: number): Surface {
  if (radius <= 0) return s;
  return blockwise(s, within, Math.ceil(radius * 3.5) + 1, (px, area) =>
    Uint8ClampedArray.from(soft(px, area, radius), (v) => v * 255),
  );
}

/** Rounds corners and takes out small bumps and holes. */
export function smooth(s: Surface, within: Rect, radius: number): Surface {
  if (radius <= 0) return s;
  return blockwise(s, within, Math.ceil(radius * 3.5) + 1, (px, area) =>
    Uint8ClampedArray.from(soft(px, area, radius), (v) => ((v - 0.5) * radius * 2.5 + 0.5) * 255),
  );
}

/**
 * Distance of every pixel to the nearest one that is on (or off), by Meijster's method: exact, and
 * its cost does not depend on the distance.
 */
export function distances(on: (i: number) => boolean, width: number, height: number): Float32Array {
  const far = width + height;
  const g = new Int32Array(width * height);
  for (let x = 0; x < width; x++) {
    g[x] = on(x) ? 0 : far;
    for (let y = 1; y < height; y++) {
      const i = y * width + x;
      g[i] = on(i) ? 0 : Math.min(far, (g[i - width] as number) + 1);
    }
    for (let y = height - 2; y >= 0; y--) {
      const i = y * width + x;
      g[i] = Math.min(g[i] as number, (g[i + width] as number) + 1);
    }
  }
  const out = new Float32Array(width * height);
  const s = new Int32Array(width);
  const t = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    const f = (x: number, i: number) => (x - i) ** 2 + (g[o + i] as number) ** 2;
    let q = 0;
    s[0] = 0;
    t[0] = 0;
    for (let u = 1; u < width; u++) {
      while (q >= 0 && f(t[q] as number, s[q] as number) > f(t[q] as number, u)) q--;
      if (q < 0) {
        q = 0;
        s[0] = u;
      } else {
        const i = s[q] as number;
        const cross = Math.floor(
          (u * u - i * i + (g[o + u] as number) ** 2 - (g[o + i] as number) ** 2) / (2 * (u - i)),
        );
        if (cross + 1 < width) {
          q++;
          s[q] = u;
          t[q] = cross + 1;
        }
      }
    }
    for (let u = width - 1; u >= 0; u--) {
      out[o + u] = Math.sqrt(f(u, s[q] as number));
      if (u === t[q]) q--;
    }
  }
  return out;
}

/** Wider by `by` pixels all round, or narrower when negative. */
export function expand(s: Surface, within: Rect, by: number): Surface {
  if (!by) return s;
  const r = Math.abs(by);
  return blockwise(s, within, Math.ceil(r) + 2, (px, area) => {
    const d = distances(
      by > 0 ? (i) => (px[i] as number) >= 128 : (i) => (px[i] as number) < 128,
      area.width,
      area.height,
    );
    const out = new Uint8ClampedArray(px.length);
    for (let i = 0; i < out.length; i++) {
      const near = Math.max(0, Math.min(1, r + 1 - (d[i] as number))) * 255;
      out[i] = by > 0 ? near : 255 - near;
    }
    return out;
  });
}

export interface Refine {
  /** Width of the strip along the edge in which hair and soft edges are looked for. */
  radius: number;
  smooth: number;
  feather: number;
  /** 0 to 1. */
  contrast: number;
  /** -1 to 1: inwards or outwards. */
  shift: number;
}

/**
 * Looks again at the pixels along the edge: how far each lies between the colours just inside and
 * just outside says how much of it belongs to the selection.
 */
export function refine(
  s: Surface,
  within: Rect,
  colours: (area: Rect) => Uint8ClampedArray,
  o: Refine,
): Surface {
  let out = o.smooth > 0 ? smooth(s, within, o.smooth) : s;
  if (o.radius > 0) {
    const r = o.radius;
    out = blockwise(out, within, Math.ceil(r * 4) + 2, (px, area) => {
      const { width, height } = area;
      const inside = distances((i) => (px[i] as number) < 128, width, height);
      const outside = distances((i) => (px[i] as number) >= 128, width, height);
      const rgba = colours(area);
      const near = (deep: Float32Array) => {
        const sums = new Float32Array(width * height * 4);
        for (let i = 0; i < width * height; i++) {
          if ((deep[i] as number) <= r) continue;
          for (let c = 0; c < 3; c++) sums[i * 4 + c] = (rgba[i * 4 + c] as number) / 255;
          sums[i * 4 + 3] = 1;
        }
        gaussian(sums, width, height, r * 1.2);
        return sums;
      };
      const front = near(inside);
      const back = near(outside);
      const made = new Uint8ClampedArray(px.length);
      for (let i = 0; i < made.length; i++) {
        made[i] = px[i] as number;
        if ((inside[i] as number) > r || (outside[i] as number) > r) continue;
        const wf = front[i * 4 + 3] as number;
        const wb = back[i * 4 + 3] as number;
        if (wf < 1e-4 || wb < 1e-4) continue;
        let dot = 0;
        let length = 0;
        for (let c = 0; c < 3; c++) {
          const f = (front[i * 4 + c] as number) / wf;
          const b = (back[i * 4 + c] as number) / wb;
          dot += ((rgba[i * 4 + c] as number) / 255 - b) * (f - b);
          length += (f - b) ** 2;
        }
        // Colours too alike to tell apart: leave the edge as it was drawn.
        const sure = Math.min(1, length / 0.02);
        const alpha = Math.max(0, Math.min(1, dot / Math.max(length, 1e-6)));
        made[i] = (px[i] as number) * (1 - sure) + alpha * 255 * sure;
      }
      return made;
    });
  }
  if (o.feather > 0) out = feather(out, within, o.feather);
  if (o.contrast > 0 || o.shift) {
    const k = 1 / Math.max(0.02, 1 - o.contrast);
    const move = o.shift * 0.5;
    out = blockwise(out, within, 0, (px) =>
      Uint8ClampedArray.from(px, (v) => ((v / 255 - 0.5 + move) * k + 0.5) * 255),
    );
  }
  return out;
}

/** The edges of the selection as straight pieces: x1, y1, x2, y2 in the pixels given. */
export function outline(px: Uint8ClampedArray, width: number, height: number): Int32Array {
  const out: number[] = [];
  const on = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && (px[y * width + x] as number) >= 128;
  for (let y = 0; y <= height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const edge = x < width && on(x, y) !== on(x, y - 1);
      if (edge && start < 0) start = x;
      else if (!edge && start >= 0) {
        out.push(start, y, x, y);
        start = -1;
      }
    }
  }
  for (let x = 0; x <= width; x++) {
    let start = -1;
    for (let y = 0; y <= height; y++) {
      const edge = y < height && on(x, y) !== on(x - 1, y);
      if (edge && start < 0) start = y;
      else if (!edge && start >= 0) {
        out.push(x, start, x, y);
        start = -1;
      }
    }
  }
  return Int32Array.from(out);
}

/** A colour layer's opacity as a selection. */
export function fromAlpha(s: Surface, x: number, y: number, within: Rect): Surface {
  const writer = new Writer(blank(1));
  for (const key of s.tiles.keys()) {
    const [tx, ty] = tileAt(key);
    const area = intersect(
      { x: tx * TILE + x, y: ty * TILE + y, width: TILE, height: TILE },
      within,
    );
    if (area.width <= 0 || area.height <= 0) continue;
    const px = readRect(s, { ...area, x: area.x - x, y: area.y - y });
    writer.write(
      area,
      Uint8ClampedArray.from({ length: px.length / 4 }, (_, i) => px[i * 4 + 3] as number),
    );
  }
  return tidy(writer.done());
}
