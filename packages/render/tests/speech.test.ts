import { expect, it } from "vitest";
import { SPEECH_RATE, speechFilter, toSpeech } from "../src/audio/speech.ts";

const RATE = 48000;
/** Loudness of a tone after the change of rate, away from the ends; 1 is unchanged. */
function through(hz: number): number {
  const tone = Float32Array.from({ length: RATE }, (_, i) =>
    Math.sin((2 * Math.PI * hz * i) / RATE),
  );
  const out = new Float32Array(SPEECH_RATE);
  // In two pieces, as files are read.
  const filter = speechFilter(RATE);
  toSpeech([tone, tone], 0, RATE, filter, out, 0, 7000);
  const from = 7000 * 3 - filter.half;
  toSpeech([tone.subarray(from), tone.subarray(from)], from, RATE, filter, out, 7000, out.length);
  let sum = 0;
  for (let i = 1000; i < 15000; i++) sum += (out[i] as number) ** 2;
  return Math.sqrt((sum / 14000) * 2);
}

it("keeps the frequencies of speech and drops those that would fold back into them", () => {
  expect(through(300)).toBeCloseTo(1, 2);
  expect(through(3000)).toBeCloseTo(1, 2);
  // Plain picking of every third sample would give 1 for both, heard at 6 and 3 kHz.
  expect(through(10000)).toBeLessThan(0.003);
  expect(through(13000)).toBeLessThan(0.003);
});

it("joins pieces without a step", () => {
  const ones = new Float32Array(RATE).fill(1);
  const out = new Float32Array(SPEECH_RATE);
  const filter = speechFilter(RATE);
  toSpeech([ones, ones], 0, RATE, filter, out, 0, SPEECH_RATE);
  for (let i = 100; i < 15900; i++) expect(Math.abs((out[i] as number) - 1)).toBeLessThan(1e-5);
});
