import { describe, expect, it } from "vitest";
import { alignSound, fft } from "../src/audio/align.ts";

const RATE = 16000;

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An event: bursts of different pitch and length at irregular moments. */
function event(seconds: number, seed = 5) {
  const next = random(seed);
  const out = new Float32Array(seconds * RATE);
  for (let at = 0; at < out.length; ) {
    const length = Math.floor((0.05 + next() * 0.4) * RATE);
    const [pitch, loud, rough] = [120 + next() * 2500, next() ** 2, next()];
    for (let i = 0; i < length && at + i < out.length; i++) {
      const envelope = Math.min(1, i / 80) * (1 - i / length);
      out[at + i] =
        loud *
        envelope *
        ((1 - rough) * Math.sin((2 * Math.PI * pitch * i) / RATE) + rough * (next() * 2 - 1));
    }
    at += length + Math.floor(next() * 0.3 * RATE);
  }
  return out;
}

/** One recorder: a stretch of the event, at its own level, with its own noise and dull microphone. */
function recording(
  source: Float32Array,
  from: number,
  seconds: number,
  { gain = 1, noise = 0, dull = 0, seed = 11 } = {},
) {
  const next = random(seed);
  const start = Math.round(from * RATE);
  const out = new Float32Array(Math.round(seconds * RATE));
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    last = (source[start + i] ?? 0) * (1 - dull) + last * dull;
    out[i] = last * gain + (next() * 2 - 1) * noise;
  }
  return out;
}

describe("aligning recordings by their sound", () => {
  const source = event(90);
  const main = recording(source, 0, 70, { noise: 0.005 });

  it.each([
    ["a later start, much quieter", 12.3456, 30, { gain: 0.05, noise: 0.0005 }],
    ["noise as loud as the event", 31.0071, 40, { gain: 0.6, noise: 0.15 }],
    ["a dull microphone", 4.5, 20, { gain: 2, dull: 0.85, noise: 0.01 }],
  ])("finds %s", (_, from, seconds, how) => {
    const got = alignSound(main, recording(source, from, seconds, how), RATE);
    console.log(_, "error ms", (got.seconds - from) * 1000, "confidence", got.confidence);
    expect(got.found).toBe(true);
    expect(Math.abs(got.seconds - from)).toBeLessThan(0.001);
  });

  it("finds a recording that began before the main one, and one that only overlaps its end", () => {
    const early = alignSound(recording(source, 8, 50), recording(source, 0, 40), RATE);
    expect(early.seconds).toBeCloseTo(-8, 3);
    const late = alignSound(main, recording(source, 62, 25, { noise: 0.02 }), RATE);
    expect(late.seconds).toBeCloseTo(62, 3);
  });

  it("says so when there is nothing in common", () => {
    expect(alignSound(main, event(30, 99), RATE).found).toBe(false);
    expect(alignSound(main, new Float32Array(RATE * 10), RATE).found).toBe(false);
    expect(alignSound(new Float32Array(0), main, RATE).found).toBe(false);
  });

  it("transforms and back", () => {
    const re = Float64Array.from({ length: 8 }, (_, i) => i);
    const im = new Float64Array(8);
    fft(re, im);
    fft(re, im, true);
    expect([...re].map((v) => v / 8)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map((v) => expect.closeTo(v)),
    );
  });
});
