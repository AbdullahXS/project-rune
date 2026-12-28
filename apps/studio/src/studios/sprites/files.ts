/** Pictures to pixels. Files are checked by their first bytes before anything is decoded. */
import { type Frame, LIMITS, type Pixels } from "@rune/sprites";
import { sniffImage } from "../../features/assets/sniff.ts";

export const MAX_FILE = 50 * 1024 * 1024;
export const ACCEPT = ["image/png", "image/webp", "image/gif"];

/** Width and height as the file states them; null when it is damaged or another kind. */
export function statedSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 30) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const type = sniffImage(b);
  const size = (width: number, height: number) => (width && height ? { width, height } : null);
  if (type === "image/png") return size(v.getUint32(16), v.getUint32(20));
  if (type === "image/gif") return size(v.getUint16(6, true), v.getUint16(8, true));
  if (type !== "image/webp") return null;
  const u24 = (at: number) => v.getUint16(at, true) | (v.getUint8(at + 2) << 16);
  const part = String.fromCharCode(...b.subarray(12, 16));
  if (part === "VP8X") return size(u24(24) + 1, u24(27) + 1);
  if (part === "VP8L") {
    const bits = v.getUint32(21, true);
    return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  return size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
}

/** Decodes one picture. `room`: pixels that may still be used. */
export async function pixelsOf(
  bytes: Uint8Array<ArrayBuffer>,
  room: number = LIMITS.pixels,
): Promise<Pixels> {
  const stated = statedSize(bytes);
  if (!stated) throw new Error("Choose PNG, WebP or GIF pictures.");
  const { width, height } = stated;
  if (width > LIMITS.side || height > LIMITS.side || width * height > room) {
    throw new Error("The pictures are too large.");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: sniffImage(bytes) as string }));
  } catch {
    throw new Error("A picture could not be decoded. The file may be damaged.");
  }
  try {
    if (bitmap.width * bitmap.height > room) throw new Error("The pictures are too large.");
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("The browser could not create a drawing surface.");
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, data };
  } finally {
    bitmap.close();
  }
}

export async function framesFrom(files: readonly File[], used = 0): Promise<Frame[]> {
  if (files.length > LIMITS.frames) throw new Error(`Choose ${LIMITS.frames} pictures at most.`);
  // "2" comes before "10".
  const order = new Intl.Collator("en", { numeric: true });
  const sorted = [...files].sort((a, b) => order.compare(a.name, b.name));
  let room = LIMITS.pixels - used;
  const out: Frame[] = [];
  for (const file of sorted) {
    if (file.size > MAX_FILE) throw new Error(`${file.name} is larger than 50 MB.`);
    const pixels = await pixelsOf(new Uint8Array(await file.arrayBuffer()), room);
    room -= pixels.width * pixels.height;
    out.push({ name: file.name.slice(0, 120), duration: 100, pixels });
  }
  return out;
}
