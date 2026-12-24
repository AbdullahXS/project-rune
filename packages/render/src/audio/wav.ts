/** Stereo WAV: 16 or 24-bit whole numbers, or 32-bit floating point. */
import type { Stereo } from "./mix.ts";

export type WavDepth = 16 | 24 | 32;

/** The most sample frames a WAV can count. */
export const maxWavFrames = (depth: WavDepth = 16) => Math.floor((0xffffffff - 44) / (depth / 4));

export function wavHeader(frames: number, rate: number, depth: WavDepth = 16): Uint8Array {
  const out = new Uint8Array(44);
  const view = new DataView(out.buffer);
  const text = (at: number, value: string) =>
    out.set(
      [...value].map((c) => c.charCodeAt(0)),
      at,
    );
  const frame = (depth / 8) * 2;
  text(0, "RIFF");
  view.setUint32(4, 36 + frames * frame, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  // 1 is whole numbers, 3 is floating point.
  view.setUint16(20, depth === 32 ? 3 : 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * frame, true);
  view.setUint16(32, frame, true);
  view.setUint16(34, depth, true);
  text(36, "data");
  view.setUint32(40, frames * frame, true);
  return out;
}

export function wavSamples([left, right]: Stereo, depth: WavDepth = 16): Uint8Array {
  const size = depth / 8;
  const out = new DataView(new ArrayBuffer(left.length * size * 2));
  const unit = (v: number) => Math.min(1, Math.max(-1, v));
  const write = (at: number, v: number) => {
    if (depth === 16) out.setInt16(at, Math.round(unit(v) * 32767), true);
    else if (depth === 32) out.setFloat32(at, unit(v), true);
    else {
      const n = Math.round(unit(v) * 8388607);
      out.setUint8(at, n & 255);
      out.setUint16(at + 1, (n >> 8) & 0xffff, true);
    }
  };
  for (let i = 0; i < left.length; i++) {
    write(i * size * 2, left[i] as number);
    write(i * size * 2 + size, right[i] as number);
  }
  return new Uint8Array(out.buffer);
}
