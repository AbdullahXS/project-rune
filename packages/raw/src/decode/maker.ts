/** The list each maker hides in its "maker note", with its own rules for where things are. */
import type { Bytes } from "../bytes.ts";
import { type Lists, readTags, type Tags } from "../tiff.ts";

export interface MakerNote {
  tags: Tags;
  /** What offsets inside are counted from. */
  base: number;
}

export function makerNote(file: Bytes, { exif, main }: Lists): MakerNote | null {
  const e = exif?.get(37500) ?? main.get(37500);
  if (!e || e.count < 16) return null;
  const { at } = e;
  const was = file.little;
  const read = (list: number, base: number, little = was): MakerNote => {
    file.little = little;
    return { tags: readTags(file, list, base).tags, base };
  };
  try {
    const head = file.text(at, 10);
    const order = (p: number) => file.u16(p, true) === 0x4949;
    if (head.startsWith("Nikon") && file.u8(at + 6) === 2) {
      const base = at + 10;
      const little = order(base);
      return read(base + file.u32(base + 4, little), base, little);
    }
    if (head.startsWith("OLYMPUS") || head.startsWith("OM SYSTEM")) {
      const p = head.startsWith("OM") ? at + 12 : at + 8;
      return read(p + 4, at, order(p));
    }
    if (head.startsWith("OLYMP")) return read(at + 8, 0);
    if (head.startsWith("PENTAX")) return read(at + 10, at, order(at + 8));
    if (head.startsWith("AOC")) return read(at + 6, 0, order(at + 4));
    if (head.startsWith("FUJIFILM")) return read(at + file.u32(at + 8, true), at, true);
    if (head.startsWith("SONY") || head.startsWith("Panasonic")) return read(at + 12, 0, true);
    return read(at, 0);
  } catch {
    return null;
  } finally {
    file.little = was;
  }
}
