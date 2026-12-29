/**
 * Pixels in tiles. A surface is never changed once it is part of a picture: an edit makes a new one
 * that shares every tile it did not touch. Undo is therefore keeping the old surface, and costs the
 * changed tiles only.
 */
import { anyFine, copyTiles, sameTile } from "./shelf.ts";

export const TILE = 256;
const HALF = 4096;

/** RGBA (colour not multiplied by opacity) or one channel, row by row. */
export type Tile = Uint8ClampedArray;
export type Channels = 1 | 4;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Surface {
  readonly channels: Channels;
  /** Value of every channel where there is no tile. */
  readonly fill: number;
  readonly tiles: ReadonlyMap<number, Tile>;
}

export const tileKey = (tx: number, ty: number) => (ty + HALF) * HALF * 2 + tx + HALF;
export const tileAt = (key: number): [number, number] => [
  (key % (HALF * 2)) - HALF,
  Math.floor(key / (HALF * 2)) - HALF,
];
export const tileOf = (v: number) => Math.floor(v / TILE);

export const blank = (channels: Channels, fill = 0): Surface => ({
  channels,
  fill,
  tiles: new Map(),
});

export const newTile = (channels: Channels, fill = 0): Tile => {
  const tile = new Uint8ClampedArray(TILE * TILE * channels);
  if (fill) tile.fill(fill);
  return tile;
};

// ── rectangles ───────────────────────────────────────────────────────────────
export const isEmpty = (r: Rect) => r.width <= 0 || r.height <= 0;
export function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}
export function union(a: Rect, b: Rect): Rect {
  if (isEmpty(a)) return b;
  if (isEmpty(b)) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
export const grow = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + by * 2,
  height: r.height + by * 2,
});
export const outward = (r: Rect): Rect => {
  const x = Math.floor(r.x);
  const y = Math.floor(r.y);
  return { x, y, width: Math.ceil(r.x + r.width) - x, height: Math.ceil(r.y + r.height) - y };
};
export const shift = (r: Rect, x: number, y: number): Rect => ({ ...r, x: r.x + x, y: r.y + y });
export const NOWHERE: Rect = { x: 0, y: 0, width: 0, height: 0 };

/** Every tile position a rectangle touches. */
export function* tilesIn(r: Rect): Generator<[number, number]> {
  if (isEmpty(r)) return;
  const right = tileOf(r.x + r.width - 1);
  const bottom = tileOf(r.y + r.height - 1);
  for (let ty = tileOf(r.y); ty <= bottom; ty++) {
    for (let tx = tileOf(r.x); tx <= right; tx++) yield [tx, ty];
  }
}

export const tileRect = (tx: number, ty: number): Rect => ({
  x: tx * TILE,
  y: ty * TILE,
  width: TILE,
  height: TILE,
});

// ── reading and writing ──────────────────────────────────────────────────────
type Lookup = (tx: number, ty: number) => Tile | undefined;

/** Copies the part of a tiled plane that `rect` covers into `out`, tightly packed. */
export function readTiles(
  lookup: Lookup,
  channels: Channels,
  fill: number,
  rect: Rect,
  out: Uint8ClampedArray,
): void {
  const { x, y, width } = rect;
  for (const [tx, ty] of tilesIn(rect)) {
    const part = intersect(rect, tileRect(tx, ty));
    const tile = lookup(tx, ty);
    for (let row = part.y; row < part.y + part.height; row++) {
      const to = ((row - y) * width + part.x - x) * channels;
      const count = part.width * channels;
      if (!tile) out.fill(fill, to, to + count);
      else {
        const from = ((row - ty * TILE) * TILE + part.x - tx * TILE) * channels;
        out.set(tile.subarray(from, from + count), to);
      }
    }
  }
}

export function readRect(s: Surface, rect: Rect, out?: Uint8ClampedArray): Uint8ClampedArray {
  const to = out ?? new Uint8ClampedArray(rect.width * rect.height * s.channels);
  readTiles((tx, ty) => s.tiles.get(tileKey(tx, ty)), s.channels, s.fill, rect, to);
  return to;
}

export function readPixel(s: Surface, x: number, y: number): number[] {
  return [...readRect(s, { x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 })];
}

/** Changes a surface. The one it started from stays as it was. */
export class Writer {
  readonly channels: Channels;
  readonly fill: number;
  private readonly tiles: Map<number, Tile>;
  /** Tiles that belong to this writer and may be written to. */
  private readonly own = new Set<number>();
  private readonly from: Surface;

  constructor(from: Surface) {
    this.from = from;
    this.channels = from.channels;
    this.fill = from.fill;
    this.tiles = copyTiles(from);
  }

  /** The surface as it is now. Its own tiles still change while the writer is in use. */
  get live(): Surface {
    return { channels: this.channels, fill: this.fill, tiles: this.tiles };
  }

  /** A tile that may be written to. */
  tile(tx: number, ty: number): Tile {
    const key = tileKey(tx, ty);
    const now = this.tiles.get(key);
    if (now && this.own.has(key)) return now;
    const made = now ? now.slice() : newTile(this.channels, this.fill);
    this.tiles.set(key, made);
    this.own.add(key);
    return made;
  }

  /** The tile before any change. */
  before(tx: number, ty: number): Tile | undefined {
    return this.from.tiles.get(tileKey(tx, ty));
  }

  put(tx: number, ty: number, tile: Tile | null): void {
    const key = tileKey(tx, ty);
    this.own.delete(key);
    if (tile) this.tiles.set(key, tile);
    else this.tiles.delete(key);
  }

  /** Writes tightly packed pixels. */
  write(rect: Rect, pixels: Uint8ClampedArray): void {
    const { channels } = this;
    for (const [tx, ty] of tilesIn(rect)) {
      const part = intersect(rect, tileRect(tx, ty));
      const tile = this.tile(tx, ty);
      for (let row = part.y; row < part.y + part.height; row++) {
        const from = ((row - rect.y) * rect.width + part.x - rect.x) * channels;
        const to = ((row - ty * TILE) * TILE + part.x - tx * TILE) * channels;
        tile.set(pixels.subarray(from, from + part.width * channels), to);
      }
    }
  }

  /** Ends the change. Tiles that hold nothing but the fill are dropped. */
  done(): Surface {
    for (const key of this.own) {
      const tile = this.tiles.get(key);
      if (tile && isPlain(tile, this.channels, this.fill)) this.tiles.delete(key);
    }
    this.own.clear();
    return { channels: this.channels, fill: this.fill, tiles: this.tiles };
  }
}

/** Nothing to see: only the fill, or no opacity anywhere. */
function isPlain(tile: Tile, channels: Channels, fill: number): boolean {
  if (channels === 4) {
    if (fill) return false;
    for (let i = 3; i < tile.length; i += 4) if (tile[i]) return false;
    return true;
  }
  for (let i = 0; i < tile.length; i++) if (tile[i] !== fill) return false;
  return true;
}

/** Uniform one-channel tiles exist once, so a large selection costs next to nothing. */
const plain = new Map<number, Tile>();
export function plainTile(value: number): Tile {
  let tile = plain.get(value);
  if (!tile) {
    tile = newTile(1, value);
    plain.set(value, tile);
  }
  return tile;
}

/** Tiles from tightly packed pixels lying at `rect`. */
export function fromPixels(
  pixels: Uint8ClampedArray,
  rect: Rect,
  channels: Channels,
  fill = 0,
): Surface {
  const writer = new Writer(blank(channels, fill));
  writer.write(rect, pixels);
  const made = writer.done();
  if (channels === 4) return made;
  const tiles = new Map<number, Tile>();
  for (const [key, tile] of made.tiles) {
    const first = tile[0] as number;
    tiles.set(key, isPlain(tile, 1, first) ? plainTile(first) : tile);
  }
  return { channels, fill, tiles };
}

// ── 16 bits ──────────────────────────────────────────────────────────────────
/**
 * The finer values some tiles were made from. A tool that writes on a tile makes a new one, which
 * has none: painted places are 8 bits, everything untouched keeps its 16.
 */
const finer = new WeakMap<Tile, Uint16Array>();
export const fineOf = (tile: Tile): Uint16Array | undefined => finer.get(tile);
export const setFine = (tile: Tile, values: Uint16Array): void => void finer.set(tile, values);
export const isFine = (s: Surface): boolean => s.channels === 4 && anyFine(s);

/** RGBA from 0 to 65535, tightly packed. */
export function fromPixels16(pixels: Uint16Array, rect: Rect): Surface {
  const tiles = new Map<number, Tile>();
  for (const [tx, ty] of tilesIn(rect)) {
    const part = intersect(rect, tileRect(tx, ty));
    const fine = new Uint16Array(TILE * TILE * 4);
    const tile = newTile(4);
    for (let row = part.y; row < part.y + part.height; row++) {
      const from = ((row - rect.y) * rect.width + part.x - rect.x) * 4;
      const to = ((row - ty * TILE) * TILE + part.x - tx * TILE) * 4;
      fine.set(pixels.subarray(from, from + part.width * 4), to);
    }
    for (let i = 0; i < fine.length; i++) tile[i] = (fine[i] as number) / 257;
    if (isPlain(tile, 4, 0)) continue;
    finer.set(tile, fine);
    tiles.set(tileKey(tx, ty), tile);
  }
  return { channels: 4, fill: 0, tiles };
}

/** RGBA from 0 to 1, as fine as it is known. */
export function readFloat(s: Surface, rect: Rect): Float32Array {
  const out = new Float32Array(rect.width * rect.height * 4);
  for (const [tx, ty] of tilesIn(rect)) {
    const tile = s.tiles.get(tileKey(tx, ty));
    if (!tile) continue;
    const from: ArrayLike<number> = finer.get(tile) ?? tile;
    const by = from === tile ? 1 / 255 : 1 / 65535;
    const part = intersect(rect, tileRect(tx, ty));
    for (let row = part.y; row < part.y + part.height; row++) {
      let i = ((row - ty * TILE) * TILE + part.x - tx * TILE) * 4;
      let o = ((row - rect.y) * rect.width + part.x - rect.x) * 4;
      for (let n = part.width * 4; n > 0; n--) out[o++] = (from[i++] as number) * by;
    }
  }
  return out;
}

/** The rectangle around all tiles. */
export function tileBounds(s: Surface): Rect {
  let out = NOWHERE;
  for (const key of s.tiles.keys()) out = union(out, tileRect(...tileAt(key)));
  return out;
}

/** The rectangle around everything that differs from the fill (or, in colour, can be seen). */
export function contentBounds(s: Surface): Rect {
  const stride = s.channels;
  const probe = stride === 4 ? 3 : 0;
  let [left, top, right, bottom] = [
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ];
  for (const [key, tile] of s.tiles) {
    const [tx, ty] = tileAt(key);
    const ox = tx * TILE;
    const oy = ty * TILE;
    if (ox >= left && oy >= top && ox + TILE - 1 <= right && oy + TILE - 1 <= bottom) continue;
    for (let y = 0; y < TILE; y++) {
      const row = y * TILE;
      let a = 0;
      while (a < TILE && tile[(row + a) * stride + probe] === s.fill) a++;
      if (a === TILE) continue;
      let b = TILE - 1;
      while (tile[(row + b) * stride + probe] === s.fill) b--;
      left = Math.min(left, ox + a);
      right = Math.max(right, ox + b);
      top = Math.min(top, oy + y);
      bottom = Math.max(bottom, oy + y);
    }
  }
  return right < left
    ? NOWHERE
    : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Where two versions of a surface differ, in whole tiles. */
export function changed(a: Surface, b: Surface): Rect[] {
  if (a === b) return [];
  const out: Rect[] = [];
  for (const key of a.tiles.keys()) {
    if (!sameTile(a, b, key)) out.push(tileRect(...tileAt(key)));
  }
  for (const key of b.tiles.keys()) if (!a.tiles.has(key)) out.push(tileRect(...tileAt(key)));
  return out;
}
