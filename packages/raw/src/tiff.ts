/** The tag lists (IFDs) that nearly every RAW format is built from. */
import { type Bytes, damaged } from "./bytes.ts";

const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const MAX_ENTRIES = 1024;
const MAX_LISTS = 64;

export interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Where the values are in the file. */
  at: number;
  little: boolean;
}

export class Tags {
  readonly file: Bytes;
  readonly entries: ReadonlyMap<number, Entry>;

  constructor(file: Bytes, entries: Map<number, Entry>) {
    this.file = file;
    this.entries = entries;
  }
  has(tag: number): boolean {
    return this.entries.has(tag);
  }
  get(tag: number): Entry | undefined {
    return this.entries.get(tag);
  }
  /** All values of a tag, at most `max` of them. */
  all(tag: number, max = 4096): number[] {
    const e = this.entries.get(tag);
    if (!e) return [];
    const out: number[] = [];
    for (let i = 0; i < Math.min(e.count, max); i++) out.push(valueAt(this.file, e, i));
    return out;
  }
  num(tag: number): number | undefined {
    const e = this.entries.get(tag);
    return e && e.count > 0 ? valueAt(this.file, e, 0) : undefined;
  }
  text(tag: number): string {
    const e = this.entries.get(tag);
    return e ? this.file.text(e.at, Math.min(e.count * (SIZES[e.type] ?? 1), 256)) : "";
  }
}

export function valueAt(file: Bytes, e: Entry, i: number): number {
  const at = e.at + i * (SIZES[e.type] ?? 1);
  switch (e.type) {
    case 3:
      return file.u16(at, e.little);
    case 4:
    case 13:
      return file.u32(at, e.little);
    case 5: {
      const under = file.u32(at + 4, e.little);
      return under ? file.u32(at, e.little) / under : 0;
    }
    case 6:
      return (file.u8(at) << 24) >> 24;
    case 8:
      return file.i16(at, e.little);
    case 9:
      return file.i32(at, e.little);
    case 10: {
      const under = file.i32(at + 4, e.little);
      return under ? file.i32(at, e.little) / under : 0;
    }
    case 11:
      return file.f32(at, e.little);
    case 12:
      return file.f64(at, e.little);
    default:
      return file.u8(at);
  }
}

/** Reads one list. Entries that point outside the file are left out. */
export function readTags(file: Bytes, at: number, base = 0): { tags: Tags; next: number } {
  const { little } = file;
  const count = file.u16(at);
  if (count > MAX_ENTRIES) throw damaged();
  const entries = new Map<number, Entry>();
  for (let i = 0; i < count; i++) {
    const p = at + 2 + i * 12;
    if (p + 12 > file.length) break;
    const type = file.u16(p + 2);
    const n = file.u32(p + 4);
    const bytes = (SIZES[type] ?? 1) * n;
    const where = bytes <= 4 ? p + 8 : file.u32(p + 8) + base;
    if (where < 0 || where + bytes > file.length) continue;
    const tag = file.u16(p);
    if (!entries.has(tag)) entries.set(tag, { tag, type, count: n, at: where, little });
  }
  const after = at + 2 + count * 12;
  return { tags: new Tags(file, entries), next: after + 4 <= file.length ? file.u32(after) : 0 };
}

export interface Lists {
  /** The first list, with what the camera says about the picture. */
  main: Tags;
  /** Every list of pictures: the chain, and the lists inside them. */
  all: Tags[];
  exif: Tags | null;
}

/** Every list reachable from the file's head. Loops and endless chains stop. */
export function readTiff(file: Bytes, head = 0): Lists {
  const order = file.u16(head, true);
  if (order !== 0x4949 && order !== 0x4d4d) throw damaged();
  file.little = order === 0x4949;
  const seen = new Set<number>();
  const all: Tags[] = [];
  const visit = (at: number): void => {
    let where = at;
    while (where > 0 && !seen.has(where) && all.length < MAX_LISTS) {
      seen.add(where);
      let list: ReturnType<typeof readTags>;
      try {
        list = readTags(file, where + head, head);
      } catch {
        return;
      }
      all.push(list.tags);
      for (const sub of list.tags.all(330, 32)) visit(sub);
      where = list.next;
    }
  };
  visit(file.u32(head + 4));
  const [main] = all;
  if (!main) throw damaged();
  let exif: Tags | null = null;
  for (const list of all) {
    const at = list.num(34665);
    if (!at || exif) continue;
    try {
      exif = readTags(file, at + head, head).tags;
    } catch {
      // Facts about the shot only; the picture does not need them.
    }
  }
  return { main, all, exif };
}
