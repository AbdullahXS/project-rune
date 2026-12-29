/**
 * Tiles on the disk. A surface whose tiles are put away looks like any other: a tile comes back
 * when it is asked for. So no tool, filter or file format knows of it.
 */
import { fineOf, type Surface, setFine, type Tile } from "./surface.ts";

/** A file that is read and written in place. Any of these may throw. */
export interface Store {
  /** Bytes it may grow to. */
  readonly limit: number;
  write(bytes: Uint8Array, at: number): void;
  read(into: Uint8Array, at: number): void;
}

/**
 * What a tile is called, so that things made from it can be told apart without holding on to it.
 * It keeps its name on the disk; one that is written to in place gets a new one.
 */
const names = new WeakMap<Tile, number>();
let last = 0;
function nameOf(tile: Tile): number {
  let name = names.get(tile);
  if (name === undefined) {
    name = ++last;
    names.set(tile, name);
  }
  return name;
}
export const touch = (tile: Tile): void => void names.set(tile, ++last);

class Slot {
  readonly name: number;
  readonly shelf: Shelf;
  readonly at: number;
  readonly size: number;
  readonly fine: boolean;
  /** The tile while something still has it, so that it stays one and the same. */
  live: WeakRef<Tile>;
  constructor(shelf: Shelf, at: number, size: number, fine: boolean, tile: Tile) {
    this.shelf = shelf;
    this.at = at;
    this.size = size;
    this.fine = fine;
    this.name = nameOf(tile);
    this.live = new WeakRef(tile);
  }
}
const slots = new WeakMap<Tile, Slot>();

/** The tiles of a surface of which some may be on the disk. */
class Tiles extends Map<number, Tile> {
  /** What stands here now: a tile, or its place on the disk. */
  raw(key: number): Tile | Slot | undefined {
    return super.get(key) as Tile | Slot | undefined;
  }
  override get(key: number): Tile | undefined {
    const there = this.raw(key);
    if (!(there instanceof Slot)) return there;
    const tile = there.shelf.take(there);
    this.set(key, tile);
    return tile;
  }
  override *values(): MapIterator<Tile> {
    for (const key of this.keys()) yield this.get(key) as Tile;
  }
  override *entries(): MapIterator<[number, Tile]> {
    for (const key of this.keys()) yield [key, this.get(key) as Tile];
  }
  override [Symbol.iterator](): MapIterator<[number, Tile]> {
    return this.entries();
  }
  override forEach(each: (tile: Tile, key: number, map: Map<number, Tile>) => void): void {
    for (const [key, tile] of this) each(tile, key, this);
  }
}

const rawOf = (s: Surface, key: number): Tile | Slot | undefined =>
  s.tiles instanceof Tiles ? s.tiles.raw(key) : s.tiles.get(key);

/** A copy to write in, which leaves on the disk what is there. */
export function copyTiles(s: Surface): Map<number, Tile> {
  if (!(s.tiles instanceof Tiles)) return new Map(s.tiles);
  const out = new Tiles();
  for (const key of s.tiles.keys()) out.set(key, s.tiles.raw(key) as Tile);
  return out;
}
/** The tiles that are in memory. */
export function* inMemory(s: Surface): Generator<Tile> {
  if (!(s.tiles instanceof Tiles)) yield* s.tiles.values();
  else
    for (const key of s.tiles.keys()) {
      const tile = s.tiles.raw(key);
      if (tile && !(tile instanceof Slot)) yield tile;
    }
}
/** Whether two surfaces have the same tile at a place, without fetching it. */
export const sameTile = (a: Surface, b: Surface, key: number): boolean =>
  nameAt(a, key) === nameAt(b, key);
/** 0: there is none. */
export function nameAt(s: Surface, key: number): number {
  const there = rawOf(s, key);
  return !there ? 0 : there instanceof Slot ? there.name : nameOf(there);
}
export function anyFine(s: Surface): boolean {
  for (const key of s.tiles.keys()) {
    const tile = rawOf(s, key);
    if (tile instanceof Slot ? tile.fine : tile && fineOf(tile)) return true;
  }
  return false;
}

const bytesOf = (b: Uint8ClampedArray | Uint16Array) =>
  new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

export class Shelf {
  private readonly store: Store;
  private end = 0;
  private readonly free = new Map<number, number[]>();
  /** Nobody can ask for a slot that is gone, so its place is free again. */
  private readonly gone = new FinalizationRegistry<{ at: number; size: number }>((place) =>
    this.giveBack(place.at, place.size),
  );
  /** Bytes in use on the disk. */
  used = 0;
  /** The disk is full, or does not answer: nothing more is put away. */
  full = false;

  constructor(store: Store) {
    this.store = store;
  }

  private giveBack(at: number, size: number): void {
    const list = this.free.get(size);
    if (list) list.push(at);
    else this.free.set(size, [at]);
    this.used -= size;
  }

  take(slot: Slot): Tile {
    const alive = slot.live.deref();
    if (alive) return alive;
    // Two parts of 16 bits beside each one of 8.
    const plain = slot.fine ? slot.size / 3 : slot.size;
    const all = new Uint8Array(slot.size);
    this.store.read(all, slot.at);
    const tile = new Uint8ClampedArray(all.slice(0, plain).buffer);
    if (slot.fine) setFine(tile, new Uint16Array(all.slice(plain).buffer));
    slot.live = new WeakRef(tile);
    names.set(tile, slot.name);
    slots.set(tile, slot);
    return tile;
  }

  private keep(tile: Tile): Slot | null {
    const fine = fineOf(tile);
    const known = slots.get(tile);
    // It may have been written to, or have got its 16 bits, since.
    if (known?.shelf === this && known.name === nameOf(tile) && known.fine === Boolean(fine))
      return known;
    const size = tile.byteLength + (fine?.byteLength ?? 0);
    const again = this.free.get(size)?.pop();
    const at = again ?? this.end;
    if (again === undefined && at + size > this.store.limit) {
      this.full = true;
      return null;
    }
    try {
      this.store.write(bytesOf(tile), at);
      if (fine) this.store.write(bytesOf(fine), at + tile.byteLength);
    } catch {
      this.full = true;
      return null;
    }
    if (again === undefined) this.end += size;
    this.used += size;
    const slot = new Slot(this, at, size, Boolean(fine), tile);
    this.gone.register(slot, { at, size });
    slots.set(tile, slot);
    return slot;
  }

  /** Puts these tiles away wherever the surfaces have them. */
  putAway(tiles: ReadonlySet<Tile>, surfaces: Iterable<Surface>): void {
    for (const s of surfaces) {
      for (const key of s.tiles.keys()) {
        const tile = rawOf(s, key);
        if (!tile || tile instanceof Slot || !tiles.has(tile)) continue;
        const slot = this.keep(tile);
        if (!slot) return;
        if (!(s.tiles instanceof Tiles)) {
          // The surface stays the same one: layers and what was worked out from them know it by that.
          const own = new Tiles();
          for (const [k, t] of s.tiles) own.set(k, t);
          (s as { tiles: ReadonlyMap<number, Tile> }).tiles = own;
        }
        (s.tiles as Tiles).set(key, slot as unknown as Tile);
      }
    }
  }
}
