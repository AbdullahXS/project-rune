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
