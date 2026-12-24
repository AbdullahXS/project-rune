/** Animated WebP put together from still ones, which the browser encodes. */
import { ascii, Bytes, concat } from "./bytes.ts";

export interface WebpFrame {
  /** A complete still WebP file. */
  file: Uint8Array;
  /** Milliseconds. */
  delay: number;
}

const chunk = (type: string, data: Uint8Array) =>
  concat([
    ascii(type),
    new Bytes().u32(data.length, true).done(),
    data,
    new Uint8Array(data.length % 2),
  ]);

const u24 = (v: number) => new Uint8Array([v & 255, (v >> 8) & 255, (v >> 16) & 255]);

/** The chunks of a RIFF WebP file, by name. */
export function webpChunks(file: Uint8Array): { type: string; data: Uint8Array }[] {
  const text = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
  if (file.length < 20 || text(0) !== "RIFF" || text(8) !== "WEBP") {
    throw new Error("Not a WebP file.");
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const out = [];
  for (let at = 12; at + 8 <= file.length; ) {
    const size = view.getUint32(at + 4, true);
    if (at + 8 + size > file.length) throw new Error("A WebP file is cut off.");
    out.push({ type: text(at), data: file.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size % 2);
  }
  return out;
}

export function writeAnimatedWebp(
  width: number,
  height: number,
  frames: readonly WebpFrame[],
  loops = 0,
): Uint8Array {
  if (!frames.length) throw new Error("An animation needs at least one frame.");
  if (width > 16383 || height > 16383) throw new Error("A WebP can be 16 383 pixels a side.");
  let alpha = false;
  const packed = frames.map(({ file, delay }) => {
    const parts = webpChunks(file).filter((c) => ["ALPH", "VP8 ", "VP8L"].includes(c.type));
    if (!parts.length) throw new Error("A frame holds no picture.");
    // Lossless WebP keeps its own alpha; lossy has it beside, in ALPH.
    alpha ||= parts.some((c) => c.type === "ALPH" || c.type === "VP8L");
    return chunk(
      "ANMF",
      concat([
        u24(0),
        u24(0),
        u24(width - 1),
        u24(height - 1),
        u24(Math.max(1, Math.round(delay))),
        // Do not blend with the last frame, and do not clear after: every frame is whole.
        new Uint8Array([2]),
        ...parts.map((c) => chunk(c.type, c.data)),
      ]),
    );
  });
  const flags = 0x02 | (alpha ? 0x10 : 0);
  const body = concat([
    ascii("WEBP"),
    chunk("VP8X", concat([new Uint8Array([flags, 0, 0, 0]), u24(width - 1), u24(height - 1)])),
    chunk("ANIM", new Bytes().u32(0, true).u16(loops, true).done()),
    ...packed,
  ]);
  return concat([ascii("RIFF"), new Bytes().u32(body.length, true).done(), body]);
}
