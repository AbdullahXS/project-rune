/** Picture files to pixels, in the worker. The size is read from the file before it is unpacked. */
import { blank, checkSize, fromPixels, Refusal, type Surface, TILE, tilesIn } from "@rune/raster";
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

export async function decode(file: Blob): Promise<Decoded> {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const type = sniffImage(head);
  if (!type) throw new Refusal("This is not a PNG, JPEG, WebP, AVIF or GIF picture.");
  const size = statedSize(head);
  if (!size) throw new Refusal("This picture does not say how large it is. It may be damaged.");
  checkSize(...size);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([file], { type }));
  } catch {
    throw new Refusal("This picture could not be read. It may be damaged.");
  }
  const { width, height } = bitmap;
  try {
    checkSize(width, height);
    return { surface: pixelsOf(bitmap), width, height };
  } finally {
    bitmap.close();
  }
}

/** Read in blocks, so the whole picture is never held twice. */
function pixelsOf(bitmap: ImageBitmap): Surface {
  const side = TILE * 4;
  const canvas = new OffscreenCanvas(side, side);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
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
      const { data } = ctx.getImageData(0, 0, rect.width, rect.height);
      for (const [key, tile] of fromPixels(data, rect, 4).tiles) tiles.set(key, tile);
    }
  }
  return { channels: 4, fill: 0, tiles };
}

/** Draws a picture block by block and packs it. */
export async function encode(
  width: number,
  height: number,
  read: (rect: { x: number; y: number; width: number; height: number }) => Uint8ClampedArray,
  type: string,
  quality: number,
  progress: (share: number) => void,
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { alpha: type !== "image/jpeg" });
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
      ctx.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h), x, y);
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
