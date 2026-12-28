/** Samples that are stored one after another, with nothing but their bits squeezed together. */
import { damaged, RawError } from "../bytes.ts";
import { Bits } from "./bits.ts";

/**
 * One line of `count` samples of `bits` bits. `packing`: "word" is 16 bits a sample; "high" fills
 * bytes from the highest bit; "low" from the lowest.
 */
export type Packing = "word" | "high" | "low";

export function plainLine(
  b: Uint8Array,
  at: number,
  count: number,
  bits: number,
  packing: Packing,
  little: boolean,
  out: Uint16Array,
): void {
  if (packing === "word") {
    const [lo, hi] = little ? [0, 1] : [1, 0];
    for (let i = 0, p = at; i < count; i++, p += 2) out[i] = b[p + lo]! | (b[p + hi]! << 8);
    return;
  }
  if (bits === 8) {
    for (let i = 0; i < count; i++) out[i] = b[at + i]!;
    return;
  }
  if (packing === "low") {
    let acc = 0;
    let have = 0;
    const mask = (1 << bits) - 1;
    for (let i = 0, p = at; i < count; i++) {
      while (have < bits) {
        acc |= b[p++]! << have;
        have += 8;
      }
      out[i] = acc & mask;
      acc >>>= bits;
      have -= bits;
    }
    return;
  }
  const from = new Bits(b, at, b.length);
  for (let i = 0; i < count; i++) out[i] = from.take(bits);
}

export function lineBytes(count: number, bits: number, packing: Packing): number {
  return packing === "word" ? count * 2 : Math.ceil((count * bits) / 8);
}

/** A whole sensor in one piece. */
export function plainSensor(
  b: Uint8Array,
  at: number,
  width: number,
  height: number,
  bits: number,
  packing: Packing,
  little: boolean,
  pitch = lineBytes(width, bits, packing),
): Uint16Array {
  if (bits < 8 || bits > 16) throw new RawError("This RAW file uses an unknown sample size.");
  if (at < 0 || pitch < lineBytes(width, bits, packing) || at + pitch * height > b.length) {
    throw damaged();
  }
  const out = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    const line = out.subarray(y * width, (y + 1) * width);
    plainLine(b, at + y * pitch, width, bits, packing, little, line);
  }
  return out;
}
