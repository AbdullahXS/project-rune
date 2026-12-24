/** Looks at downloaded files before anything decodes them. */
import { sniffImage } from "../../features/assets/sniff.ts";
import { LIMITS, OnlineError } from "./net.ts";

/** Width and height from the head of a PNG, JPEG or WebP. */
export function sizeOf(b: Uint8Array): [number, number] | null {
  if (b.length < 30) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const mime = sniffImage(b);
  if (mime === "image/png") return [view.getUint32(16), view.getUint32(20)];
  if (mime === "image/webp") {
    const chunk = view.getUint32(12);
    if (chunk === 0x56503820) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
    if (chunk === 0x5650384c) {
      const bits = view.getUint32(21, true);
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
    if (chunk !== 0x56503858) return null;
    const three = (at: number) => view.getUint16(at, true) + ((b[at + 2] as number) << 16) + 1;
    return [three(24), three(27)];
  }
  if (mime !== "image/jpeg") return null;
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1] as number;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [view.getUint16(at + 7), view.getUint16(at + 5)];
    }
    const alone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9);
    at += alone ? 2 : 2 + view.getUint16(at + 2);
  }
  return null;
}

/** The true type of a picture that is safe to decode. */
export function checkPicture(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" {
  const mime = sniffImage(bytes);
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/webp") {
    throw new OnlineError("The file is not a PNG, JPEG or WebP picture.", "type");
  }
  const size = sizeOf(bytes);
  if (!size?.[0] || !size[1]) throw new OnlineError("The picture is damaged.", "type");
  if (Math.max(...size) > LIMITS.side || size[0] * size[1] > LIMITS.pixels) {
    throw new OnlineError("The picture has too many pixels.", "size");
  }
  return mime;
}

/** Text of an SVG with nothing that runs or loads. The cleaner still rebuilds it before use. */
export function checkSvg(bytes: Uint8Array): string {
  const source = new TextDecoder().decode(bytes);
  if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(source)) {
    throw new OnlineError("The file is not an SVG drawing.", "type");
  }
  if (/<!DOCTYPE|<!ENTITY|<script|<foreignObject|javascript:|[\s/"']on[a-z]+\s*=/i.test(source)) {
    throw new OnlineError("The drawing holds a script and was refused.", "type");
  }
  return source;
}
