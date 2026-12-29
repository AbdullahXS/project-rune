/** Picture files to pixels, in the worker. The size is read from the file before it is unpacked. */
import {
  blank,
  checkSize,
  fromPixels,
  isPng16,
  Refusal,
  readPng16,
  type Space,
  type Surface,
  setFine,
  TILE,
  tileKey,
  tilesIn,
} from "@rune/raster";
import { sniffImage } from "../features/assets/sniff.ts";

const HEAD = 512 * 1024;
const text = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n));

/** Width and height as the file states them, or null when it does not say. */
export function statedSize(b: Uint8Array): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    switch (sniffImage(b)) {
      case "image/png":
        return [v.getUint32(16), v.getUint32(20)];
      case "image/gif":
        return [v.getUint16(6, true), v.getUint16(8, true)];
      case "image/webp": {
        const kind = text(b, 12, 4);
        if (kind === "VP8X") {
          const three = (at: number) => v.getUint16(at, true) + (v.getUint8(at + 2) << 16) + 1;
          return [three(24), three(27)];
        }
        if (kind === "VP8L") {
          const bits = v.getUint32(21, true);
          return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
        }
        return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
      }
      case "image/avif":
        for (let i = 0; i + 16 < b.length; i++) {
          if (b[i] === 0x69 && text(b, i, 4) === "ispe")
            return [v.getUint32(i + 8), v.getUint32(i + 12)];
        }
        return null;
      case "image/jpeg":
        for (let i = 2; i + 9 < b.length; ) {
          if (b[i] !== 0xff) return null;
          const mark = b[i + 1] as number;
          if (mark === 0xff) i++;
          // Start of frame, except the three marks between them that mean something else.
          else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
            return [v.getUint16(i + 7), v.getUint16(i + 5)];
          else i += 2 + v.getUint16(i + 2);
        }
        return null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export interface Decoded {
  surface: Surface;
  width: number;
  height: number;
}

/** `space`: what the numbers of the pixels are to mean. */
export async function decode(file: Blob, space: Space = "srgb"): Promise<Decoded> {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const type = sniffImage(head);
  if (!type) throw new Refusal("This is not a PNG, JPEG, WebP, AVIF or GIF picture.");
  const size = statedSize(head);
  if (!size) throw new Refusal("This picture does not say how large it is. It may be damaged.");
  checkSize(...size);
  // Browsers would hand it over with 8.
  if (isPng16(head)) return readPng16(new Blob([file]), space);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([file], { type }));
  } catch {
    throw new Refusal("This picture could not be read. It may be damaged.");
  }
  const { width, height } = bitmap;
  try {
    checkSize(width, height);
    return { surface: pixelsOf(bitmap, space), width, height };
  } finally {
    bitmap.close();
  }
}

/** Read in blocks, so the whole picture is never held twice. */
function pixelsOf(bitmap: ImageBitmap, colorSpace: Space): Surface {
  const side = TILE * 4;
  const canvas = new OffscreenCanvas(side, side);
  const ctx = canvas.getContext("2d", { willReadFrequently: true, colorSpace });
  if (!ctx) throw new Error("No 2d context");
  const tiles = new Map(blank(4).tiles);
  for (let y = 0; y < bitmap.height; y += side) {
    for (let x = 0; x < bitmap.width; x += side) {
      const rect = {
        x,
        y,
        width: Math.min(side, bitmap.width - x),
        height: Math.min(side, bitmap.height - y),
      };
      ctx.clearRect(0, 0, side, side);
      ctx.drawImage(bitmap, -x, -y);
      const { data } = ctx.getImageData(0, 0, rect.width, rect.height, { colorSpace });
      for (const [key, tile] of fromPixels(data, rect, 4).tiles) tiles.set(key, tile);
    }
  }
  return { channels: 4, fill: 0, tiles };
}

/**
 * Gives the tiles of a developed photograph the 16 bits it was developed with. `file` is the TIFF
 * that @rune/raw writes: whole lines of red, green and blue, not packed. Returns whether it is the
 * same picture; if not, nothing is changed.
 */
export async function refine(surface: Surface, file: Blob, size: Size): Promise<boolean> {
  const head = new DataView(await file.slice(0, 64 * 1024).arrayBuffer());
  const count = head.getUint16(8, true);
  const tags = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const at = 10 + i * 12;
    const short = head.getUint16(at + 2, true) === 3;
    tags.set(
      head.getUint16(at, true),
      short ? head.getUint16(at + 8, true) : head.getUint32(at + 8, true),
    );
  }
  const { width, height } = size;
  if (tags.get(256) !== width || tags.get(257) !== height) return false;
  // The lines follow one another to the end of the file.
  const start = file.size - width * height * 6;
  if (start < 8) return false;
  const made = new Map<number, Uint16Array>();
  let off = 0;
  let seen = 0;
  for (let y = 0; y < height; y += TILE) {
    const rows = Math.min(TILE, height - y);
    const from = start + y * width * 6;
    const px = new Uint16Array(await file.slice(from, from + rows * width * 6).arrayBuffer());
    for (const [tx, ty] of tilesIn({ x: 0, y, width, height: rows })) {
      const tile = surface.tiles.get(tileKey(tx, ty));
      if (!tile) continue;
      const fine = Uint16Array.from(tile, (v) => v * 257);
      const right = Math.min(TILE, width - tx * TILE);
      for (let r = 0; r < rows; r++) {
        for (let x = 0; x < right; x++) {
          const s = (r * width + tx * TILE + x) * 3;
          const o = (r * TILE + x) * 4;
          for (let c = 0; c < 3; c++) fine[o + c] = px[s + c] as number;
          if ((x & 7) === 0) {
            off += Math.abs((px[s + 1] as number) / 257 - (tile[o + 1] as number));
            seen++;
          }
        }
      }
      made.set(tileKey(tx, ty), fine);
    }
  }
  // Developed by another version, or otherwise: painted places would not fit the rest any more.
  if (!seen || off / seen > 3) return false;
  for (const [key, fine] of made) setFine(surface.tiles.get(key) as Uint8ClampedArray, fine);
  return true;
}
interface Size {
  width: number;
  height: number;
}

/** Draws a picture block by block and packs it. */
export async function encode(
  width: number,
  height: number,
  read: (rect: { x: number; y: number; width: number; height: number }) => Uint8ClampedArray,
  type: string,
  quality: number,
  colorSpace: Space,
  progress: (share: number) => void,
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { alpha: type !== "image/jpeg", colorSpace });
  if (!ctx) throw new Error("No 2d context");
  const strip = 256;
  for (let y = 0; y < height; y += strip) {
    const h = Math.min(strip, height - y);
    for (const [tx] of tilesIn({ x: 0, y: 0, width, height: 1 })) {
      if (tx % 4) continue;
      const x = tx * TILE;
      const w = Math.min(TILE * 4, width - x);
      const px = read({ x, y, width: w, height: h });
      if (type === "image/jpeg") onWhite(px);
      ctx.putImageData(
        new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h, { colorSpace }),
        x,
        y,
      );
    }
    progress((y + h) / height);
  }
  const file = await canvas.convertToBlob({ type, quality });
  canvas.width = canvas.height = 1;
  if (file.type !== type) throw new Error(`Cannot write ${type}`);
  return file;
}

function onWhite(px: Uint8ClampedArray): void {
  for (let i = 0; i < px.length; i += 4) {
    const a = (px[i + 3] as number) / 255;
    if (a === 1) continue;
    for (let c = i; c < i + 3; c++) px[c] = (px[c] as number) * a + 255 * (1 - a);
    px[i + 3] = 255;
  }
}
