/** Pictures of light (`.hdr`, `.exr`) from outside: size and shape first, then the pixels. */
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

export class LightFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LightFileError";
  }
}

/** Fixed limits against files made to do harm; 16K is the largest any library offers. */
export const LIGHT_LIMITS = { bytes: 500 * 1024 * 1024, width: 16384, height: 8192 } as const;

export interface LightFile {
  mime: "image/vnd.radiance" | "image/x-exr";
  width: number;
  height: number;
}

const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to));

function radianceSize(bytes: Uint8Array): [number, number] | null {
  // The header is a few lines of text and ends with the size.
  const match = /\n-Y\s+(\d{1,7})\s+\+X\s+(\d{1,7})\s*\n/.exec(ascii(bytes, 0, 8192));
  return match ? [Number(match[2]), Number(match[1])] : null;
}

/**
 * Walks the whole header: three's reader looks for the end of each name without ever giving up, so
 * a header cut short would keep it busy for good.
 */
function exrSize(bytes: Uint8Array): [number, number] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Several pictures in one file, or deep ones, are not pictures of light.
  if (view.byteLength < 9 || view.getUint8(5) & 0b11000) return null;
  let at = 8;
  const word = () => {
    const from = at;
    while (at < view.byteLength && at - from < 256 && view.getUint8(at) !== 0) at++;
    return at < view.byteLength && view.getUint8(at) === 0 ? ascii(bytes, from, at++) : null;
  };
  let size: [number, number] | null = null;
  // Attributes: name, type, length, value; an empty name ends them.
  for (;;) {
    const name = word();
    if (name === "") return size;
    if (name === null || !word() || at + 4 > view.byteLength) return null;
    const length = view.getUint32(at, true);
    at += 4;
    if (at + length > view.byteLength) return null;
    if (name === "channels" && (length < 1 || view.getUint8(at + length - 1) !== 0)) return null;
    if (name === "dataWindow") {
      if (length !== 16) return null;
      const read = (offset: number) => view.getInt32(at + offset, true);
      size = [read(8) - read(0) + 1, read(12) - read(4) + 1];
    }
    at += length;
  }
}

/** What a file is, from its first bytes. Throws a `LightFileError` with a sentence for people. */
export function checkLight(bytes: Uint8Array): LightFile {
  if (bytes.byteLength > LIGHT_LIMITS.bytes)
    throw new LightFileError("The picture is over 500 MB.");
  const radiance = /^#\?(RADIANCE|RGBE)/.test(ascii(bytes, 0, 10));
  const exr = ascii(bytes, 0, 4) === "v/1\x01";
  if (!radiance && !exr) throw new LightFileError("Only .hdr and .exr pictures can light a scene.");
  const size = radiance ? radianceSize(bytes) : exrSize(bytes);
  if (!size || size[0] < 1 || size[1] < 1) throw new LightFileError("The picture is damaged.");
  const [width, height] = size;
  if (width > LIGHT_LIMITS.width || height > LIGHT_LIMITS.height) {
    throw new LightFileError("The picture is larger than 16384 × 8192. Use a smaller version.");
  }
  if (Math.abs(width / height - 2) > 0.02) {
    throw new LightFileError("The picture must show all directions: twice as wide as high.");
  }
  return { mime: radiance ? "image/vnd.radiance" : "image/x-exr", width, height };
}

/** The pixels, as three's loaders give them: `.exr` rows run from the bottom up. */
export function readLight(bytes: Uint8Array) {
  const file = checkLight(bytes);
  try {
    const exr = file.mime === "image/x-exr";
    const buffer = new Uint8Array(bytes).buffer;
    const read = (exr ? new EXRLoader() : new HDRLoader()).parse(buffer);
    const { data, width, height } = read;
    // A file cut short comes back with fewer pixels, not with an error.
    const pixels = file.width * file.height;
    if (!data || data.length < pixels * (exr ? 1 : 4)) throw new Error();
    if (width !== file.width || height !== file.height) throw new Error();
    return { ...file, read: { ...read, data }, bottomUp: exr };
  } catch {
    throw new LightFileError("The picture is damaged or packed in a way Rune cannot read.");
  }
}
