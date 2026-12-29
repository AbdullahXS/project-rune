/** Placing things with a matrix by what an element can do: turn, mirror and stretch. */
import { applyMatrix, type Matrix } from "@rune/graphics";
import type { Box, Look } from "./parts.ts";

export interface Placed extends Pick<Look, "box" | "rotate" | "flipX" | "flipY"> {
  /** The matrix leans the box, which an element cannot. */
  leans: boolean;
}

/** Where a box ends up. */
export function placed(box: Box, m: Matrix): Placed {
  const [a, b, c, d] = m;
  const sx = Math.hypot(a, b);
  const sy = Math.hypot(c, d);
  const flipped = a * d - b * c < 0;
  const leans = Math.abs(a * c + b * d) > 0.01 * Math.max(1e-12, sx * sy);
  // A quarter turn or half a turn with a mirror is told as the smallest turn that does the same.
  let rotate = (Math.atan2(b, a) * 180) / Math.PI;
  let flipX = false;
  let flipY = flipped;
  if (flipped && Math.abs(Math.abs(rotate) - 180) < 0.01) {
    rotate = 0;
    flipX = true;
    flipY = false;
  }
  rotate = Math.round(rotate * 1000) / 1000;
  if (Math.abs(rotate) < 0.005) rotate = 0;
  const centre = applyMatrix(m, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const width = box.width * sx;
  const height = box.height * sy;
  return {
    box: { x: centre.x - width / 2, y: centre.y - height / 2, width, height },
    ...(rotate && { rotate }),
    ...(flipX && { flipX }),
    ...(flipY && { flipY }),
    leans,
  };
}

/** The size a picture file states, or null. Never decodes it. */
export function pictureSize(b: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const is = (at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
  const size = (width: number, height: number) =>
    width > 0 && height > 0 ? { width, height } : null;
  try {
    if (b[0] === 0x89 && is(1, "PNG")) return size(v.getUint32(16), v.getUint32(20));
    if (is(0, "GIF8")) return size(v.getUint16(6, true), v.getUint16(8, true));
    if (is(0, "RIFF") && is(8, "WEBP")) {
      if (is(12, "VP8X")) {
        const three = (at: number) => v.getUint16(at, true) + (v.getUint8(at + 2) << 16) + 1;
        return size(three(24), three(27));
      }
      if (is(12, "VP8L")) {
        const bits = v.getUint32(21, true);
        return size((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
      }
      return size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i + 9 < b.length; ) {
        if (b[i] !== 0xff) return null;
        const mark = b[i + 1] as number;
        if (mark === 0xff) i++;
        else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
          return size(v.getUint16(i + 7), v.getUint16(i + 5));
        else i += 2 + v.getUint16(i + 2);
      }
    }
  } catch {
    // Cut off: no size.
  }
  return null;
}
