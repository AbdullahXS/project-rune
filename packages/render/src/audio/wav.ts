/** 16-bit stereo WAV. */
import type { Stereo } from "./mix.ts";

export const MAX_WAV_FRAMES = Math.floor((0xffffffff - 44) / 4);

export function wavHeader(frames: number, rate: number): Uint8Array {
  const out = new Uint8Array(44);
  const view = new DataView(out.buffer);
  const text = (at: number, value: string) =>
    out.set(
      [...value].map((c) => c.charCodeAt(0)),
      at,
    );
  text(0, "RIFF");
  view.setUint32(4, 36 + frames * 4, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, frames * 4, true);
  return out;
}

export function wavSamples([left, right]: Stereo): Uint8Array {
  const out = new DataView(new ArrayBuffer(left.length * 4));
  const pcm = (v: number) => Math.round(Math.min(1, Math.max(-1, v)) * 32767);
  for (let i = 0; i < left.length; i++) {
    out.setInt16(i * 4, pcm(left[i] as number), true);
    out.setInt16(i * 4 + 2, pcm(right[i] as number), true);
  }
  return new Uint8Array(out.buffer);
}
