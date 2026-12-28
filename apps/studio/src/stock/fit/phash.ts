/**
 * A perceptual hash (pHash): the lowest frequencies of the picture's brightness, each above or
 * below their median. Resizing and recompression leave them alone; a different picture does not.
 */
import type { Pixels } from "./measure.ts";

const SIDE = 32;
const LOW = 8;
/** Bits in which two copies of one picture may differ. */
export const SAME = 8;

const COS = Array.from({ length: LOW }, (_, u) =>
  Float32Array.from({ length: SIDE }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * SIDE))),
);

/** Average brightness in a 32 by 32 grid. */
function shrink({ data, width, height }: Pixels): Float32Array {
  const out = new Float32Array(SIDE * SIDE);
  for (let row = 0; row < SIDE; row++) {
    const y0 = Math.floor((row * height) / SIDE);
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * height) / SIDE));
    for (let col = 0; col < SIDE; col++) {
      const x0 = Math.floor((col * width) / SIDE);
      const x1 = Math.max(x0 + 1, Math.floor(((col + 1) * width) / SIDE));
      let sum = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4;
          const a = data[i + 3]! / 255;
          sum +=
            (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) * a + 255 * (1 - a);
        }
      }
      out[row * SIDE + col] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/** 16 hex digits, or null for a picture too flat to tell from any other flat one. */
export function phash(pixels: Pixels): string | null {
  const grey = shrink(pixels);
  const rows = new Float32Array(SIDE * LOW);
  for (let y = 0; y < SIDE; y++) {
    for (let u = 0; u < LOW; u++) {
      let sum = 0;
      for (let x = 0; x < SIDE; x++) sum += grey[y * SIDE + x]! * COS[u]![x]!;
      rows[y * LOW + u] = sum;
    }
  }
  const low: number[] = [];
  for (let v = 0; v < LOW; v++) {
    for (let u = 0; u < LOW; u++) {
      let sum = 0;
      for (let y = 0; y < SIDE; y++) sum += rows[y * LOW + u]! * COS[v]![y]!;
      low.push(sum);
    }
  }
  // The first is the overall brightness and says nothing about what is shown.
  const rest = low.slice(1);
  if (Math.max(...rest.map(Math.abs)) < 600) return null;
  const median = [...rest].sort((a, b) => a - b)[rest.length >> 1]!;
  let out = "";
  for (let i = 0; i < 64; i += 4) {
    let digit = 0;
    for (let j = 0; j < 4; j++) digit = (digit << 1) | (i + j > 0 && low[i + j]! > median ? 1 : 0);
    out += digit.toString(16);
  }
  return out;
}

export function differing(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < 16; i += 4) {
    let x = Number.parseInt(a.slice(i, i + 4), 16) ^ Number.parseInt(b.slice(i, i + 4), 16);
    for (; x; x &= x - 1) bits++;
  }
  return bits;
}

/** The same picture: close hashes, and of the same shape, which resizing keeps. */
export const samePicture = (
  a: { hash: string; ratio: number },
  b: { hash: string; ratio: number },
) => differing(a.hash, b.hash) <= SAME && Math.abs(Math.log(a.ratio / b.ratio)) < 0.04;
