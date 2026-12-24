/** Smaller copies of tiles for zoomed-out views, made when asked for and only where pixels changed. */
import { type Rect, readTiles, type Surface, TILE, type Tile, tileKey } from "./surface.ts";

/** Tiles written to in place, during a brush stroke, count up here so that copies notice. */
const versions = new WeakMap<Tile, number>();
export const touch = (tile: Tile) => versions.set(tile, (versions.get(tile) ?? 0) + 1);
export const versionOf = (tile: Tile | undefined) => (tile ? (versions.get(tile) ?? 0) : 0);

interface Small {
  kids: (Tile | undefined)[];
  version: number;
  tile: Tile | undefined;
}

export class Mips {
  private readonly owners = new Map<string, Map<string, Small>>();

  /** `owner` names the layer or mask, so that its next version replaces this one. */
  tile(owner: string, s: Surface, level: number, tx: number, ty: number): Tile | undefined {
    if (level === 0) return s.tiles.get(tileKey(tx, ty));
    let held = this.owners.get(owner);
    if (!held) {
      held = new Map();
      this.owners.set(owner, held);
    }
    const kids = [0, 1, 2, 3].map((i) =>
      this.tile(owner, s, level - 1, tx * 2 + (i & 1), ty * 2 + (i >> 1)),
    );
    const version = kids.reduce((sum, k) => sum + versionOf(k), 0);
    const key = `${level}:${tx}:${ty}`;
    const now = held.get(key);
    if (now && now.version === version && now.kids.every((k, i) => k === kids[i])) return now.tile;
    const tile = kids.some(Boolean) ? halve(kids, s) : undefined;
    held.set(key, { kids, version, tile });
    return tile;
  }

  /** Reads a rectangle given in pixels of `level`; the surface lies at `x`, `y` in full pixels. */
  read(owner: string, s: Surface, x: number, y: number, level: number, rect: Rect) {
    const k = 2 ** level;
    const out = new Uint8ClampedArray(rect.width * rect.height * s.channels);
    readTiles(
      (tx, ty) => this.tile(owner, s, level, tx, ty),
      s.channels,
      s.fill,
      { ...rect, x: rect.x - Math.round(x / k), y: rect.y - Math.round(y / k) },
      out,
    );
    return out;
  }

  /** Forgets the copies of everything not in use any more. */
  keep(owners: ReadonlySet<string>): void {
    for (const owner of this.owners.keys()) if (!owners.has(owner)) this.owners.delete(owner);
  }

  get bytes(): number {
    let sum = 0;
    for (const held of this.owners.values()) {
      for (const { tile } of held.values()) sum += tile?.byteLength ?? 0;
    }
    return sum;
  }
}

function halve(kids: (Tile | undefined)[], s: Surface): Tile {
  const ch = s.channels;
  const out = new Uint8ClampedArray(TILE * TILE * ch);
  if (s.fill) out.fill(s.fill);
  const half = TILE / 2;
  for (const [i, kid] of kids.entries()) {
    if (!kid) continue;
    const ox = (i & 1) * half;
    const oy = (i >> 1) * half;
    for (let y = 0; y < half; y++) {
      let from = y * 2 * TILE * ch;
      let to = ((oy + y) * TILE + ox) * ch;
      const down = TILE * ch;
      for (let x = 0; x < half; x++, from += 2 * ch, to += ch) {
        if (ch === 1) {
          out[to] =
            ((kid[from] as number) +
              (kid[from + 1] as number) +
              (kid[from + down] as number) +
              (kid[from + down + 1] as number)) /
            4;
          continue;
        }
        const a = kid[from + 3] as number;
        const b = kid[from + 7] as number;
        const c = kid[from + down + 3] as number;
        const d = kid[from + down + 7] as number;
        const sum = a + b + c + d;
        if (!sum) continue;
        for (let n = 0; n < 3; n++) {
          out[to + n] =
            ((kid[from + n] as number) * a +
              (kid[from + 4 + n] as number) * b +
              (kid[from + down + n] as number) * c +
              (kid[from + down + 4 + n] as number) * d) /
            sum;
        }
        out[to + 3] = sum / 4;
      }
    }
  }
  return out;
}
