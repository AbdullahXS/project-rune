/** File type from the first bytes. Names and declared MIME types are never trusted. */
export type ImageMime = "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "image/avif";
export type FontMime = "font/woff2" | "font/woff" | "font/ttf" | "font/otf";

const ascii = (b: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...b.subarray(from, from + length));

export function sniffImage(b: Uint8Array): ImageMime | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (ascii(b, 0, 4) === "GIF8") return "image/gif";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  if (ascii(b, 4, 4) === "ftyp" && /^avi[fs]$/.test(ascii(b, 8, 4))) return "image/avif";
  return null;
}

export function sniffFont(b: Uint8Array): FontMime | null {
  if (b.length < 4) return null;
  const tag = ascii(b, 0, 4);
  if (tag === "wOF2") return "font/woff2";
  if (tag === "wOFF") return "font/woff";
  if (tag === "OTTO") return "font/otf";
  if (tag === "true" || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0)) return "font/ttf";
  return null;
}

/**
 * Whether the first bytes are those of footage or sound. Only chooses the importer: the file is
 * then opened and checked properly.
 */
export function looksLikeMedia(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  const brand = ascii(b, 4, 4);
  if (brand === "ftyp") return !/^(avi[fs]|hei[cx]|mif1|crx )$/.test(ascii(b, 8, 4));
  if (brand === "moov" || brand === "mdat" || brand === "wide") return true;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return true;
  if (ascii(b, 0, 4) === "RIFF") return ascii(b, 8, 4) === "WAVE";
  if (["OggS", "fLaC"].includes(ascii(b, 0, 4)) || ascii(b, 0, 3) === "ID3") return true;
  // MPEG audio and AAC frames start with eleven or more set bits.
  return b[0] === 0xff && ((b[1] as number) & 0xe0) === 0xe0;
}

/** Whether the first bytes are those of a 3D model or a picture of light. */
export const looksLikeSceneFile = (b: Uint8Array): boolean =>
  ["glTF", "v/1\x01"].includes(ascii(b, 0, 4)) || /^#\?(RADIANCE|RGBE)/.test(ascii(b, 0, 10));

/** Whether the first bytes are those of a camera's RAW file, or of a TIFF, which begins the same. */
export const looksLikeCamera = (b: Uint8Array): boolean =>
  ["II*\0", "MM\0*", "IIRO", "IIRS", "MMOR", "IIU\0", "FUJI"].includes(ascii(b, 0, 4)) ||
  ascii(b, 4, 8) === "ftypcrx ";
