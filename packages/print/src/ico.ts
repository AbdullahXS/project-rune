/** Icon files holding one PNG for each size, as every current system reads them. */
import { Bytes } from "./bytes.ts";

export interface IconImage {
  /** Width and height; icons are square and at most 256. */
  size: number;
  png: Uint8Array;
}

export function writeIco(images: readonly IconImage[]): Uint8Array {
  if (!images.length) throw new Error("An icon needs at least one size.");
  const out = new Bytes().u16(0, true).u16(1, true).u16(images.length, true);
  let at = 6 + images.length * 16;
  for (const { size, png } of images) {
    if (!(size >= 1 && size <= 256)) throw new Error("An icon can be 256 pixels a side.");
    out
      .u8(size % 256)
      .u8(size % 256)
      .u8(0)
      .u8(0)
      .u16(1, true)
      .u16(32, true);
    out.u32(png.length, true).u32(at, true);
    at += png.length;
  }
  for (const { png } of images) out.put(png);
  return out.done();
}
