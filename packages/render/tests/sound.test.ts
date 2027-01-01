import type { AudioClip } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { Limiter } from "../src/audio/limiter.ts";
import {
  bare,
  EDGE,
  mixReady,
  mixSegment,
  type Pcm,
  type Stereo,
  segments,
  sourceRange,
  stereo,
} from "../src/audio/mix.ts";
import { addPeaks, type Peaks, peakColumns } from "../src/audio/peaks.ts";
import { loopPosition } from "../src/audio/player.ts";
import { wavHeader, wavSamples } from "../src/audio/wav.ts";

const RATE = 48000;

const clip = (over: Partial<AudioClip> = {}): AudioClip => ({
  id: "c",
  assetId: "a",
  start: 0,
  end: 1,
  offset: 0,
  speed: 1,
  loop: false,
  gain: () => 1,
  ...over,
});

/** A file whose sample n holds the value n / length, so positions can be read back. */
function ramp(length: number, rate = RATE): Pcm {
  const data = stereo(length);
  for (let i = 0; i < length; i++) data[0][i] = data[1][i] = i / length;
  return { data, from: 0, rate };
}

/** Mixes a whole clip in pieces of `size` samples. */
function run(c: AudioClip, duration: number, frames: number, pcm: Pcm, size = frames): Stereo {
  const out = stereo(frames);
  for (let base = 0; base < frames; base += size) {
    const piece = stereo(Math.min(size, frames - base));
    for (const s of segments(c, duration, base, base + piece[0].length, RATE)) {
      mixSegment(piece, base, RATE, c, duration, s, pcm);
    }
    out[0].set(piece[0], base);
    out[1].set(piece[1], base);
  }
  return out;
}

describe("clip scheduling", () => {
  it("covers only the samples inside the clip", () => {
    expect(segments(clip({ start: 0.5, end: 1 }), 10, 0, RATE * 2, RATE)).toEqual([
      { from: 24000, to: 48000, position: 0 },
    ]);
    expect(segments(clip({ start: 3, end: 4 }), 10, 0, RATE, RATE)).toEqual([]);
  });

  it("cuts a looping clip at each wrap, without gaps or overlaps", () => {
    const parts = segments(
      clip({ end: 10, loop: true, offset: 0.1, speed: 1.3 }),
      0.37,
      0,
      10 * RATE,
      RATE,
    );
    expect(parts[0]?.from).toBe(0);
    expect(parts.at(-1)?.to).toBe(10 * RATE);
    parts.forEach((part, i) => {
      if (i) expect(part.from).toBe(parts[i - 1]?.to);
      expect(part.position).toBeGreaterThanOrEqual(0);
      expect(part.position).toBeLessThan(0.37);
    });
    expect(parts.length).toBe(Math.ceil((0.1 + 13) / 0.37));
  });

  it("asks for every file frame a segment reads", () => {
    const part = { from: 100, to: 200, position: 1 };
    const range = sourceRange(clip({ speed: 2 }), part, RATE, 44100);
    expect(range.from).toBeLessThanOrEqual(44099);
    expect(range.to).toBeGreaterThan((1 + (99 / RATE) * 2) * 44100 + 2);
  });

  it("wraps the playhead inside a loop", () => {
    const loop = { start: 100, end: 200 };
    expect(loopPosition(150, 0, loop)).toBe(150);
    expect(loopPosition(150, 60, loop)).toBe(110);
    expect(loopPosition(150, 1060, loop)).toBe(110);
    expect(loopPosition(150, 1060, null)).toBe(1210);
  });
});

describe("mixing", () => {
  it("copies samples exactly at normal speed, inside the edge ramps", () => {
    const pcm = ramp(RATE);
    const out = run(clip(), 1, RATE, pcm);
    const edge = Math.ceil(EDGE * RATE);
    for (const i of [edge, 1000, 24000, RATE - edge]) expect(out[0][i]).toBe(pcm.data[0][i]);
    expect(out[0][0]).toBe(0);
    expect(Math.abs(out[0][RATE - 1] as number)).toBeLessThan(0.02);
  });

  it("turns the far side down when a sound is placed left or right, and adds nothing", () => {
    const pcm = ramp(RATE);
    const centre = run(clip(), 1, RATE, pcm);
    const right = run(clip({ pan: () => 1 }), 1, RATE, pcm);
    expect(right[0].every((v) => v === 0)).toBe(true);
    expect(right[1]).toEqual(centre[1]);
    const left = run(clip({ pan: () => -0.5 }), 1, RATE, pcm);
    expect(left[0]).toEqual(centre[0]);
    expect(left[1][30000]).toBeCloseTo((centre[1][30000] as number) / 2, 6);
    expect(run(clip({ pan: () => 0 }), 1, RATE, pcm)).toEqual(centre);
  });

  it("moves a sound from left to right without a step, whatever size the pieces are", () => {
    const c = clip({ pan: (t) => 2 * t - 1 });
    const flat: Pcm = { data: stereo(RATE), from: 0, rate: RATE };
    flat.data[0].fill(0.5);
    flat.data[1].fill(0.5);
    const whole = run(c, 1, RATE, flat);
    expect(run(c, 1, RATE, flat, 977)).toEqual(whole);
    let step = 0;
    for (let i = 200; i < RATE - 200; i++) {
      for (const side of whole) {
        step = Math.max(step, Math.abs((side[i] as number) - (side[i - 1] as number)));
      }
    }
    expect(step).toBeLessThan(1e-4);
    expect(whole[0][RATE / 4]).toBeCloseTo(0.5, 6);
    expect(whole[1][RATE / 4]).toBeCloseTo(0.25, 3);
  });

  it("places sound that has been through its effects in the same way", () => {
    const pcm = ramp(4800);
    const c = clip({ end: 0.1, pan: () => 0.75 });
    const plain = run(c, 0.1, 4800, pcm);
    const ready = stereo(4800);
    mixReady(ready, 0, RATE, c, pcm.data, 0);
    for (const side of [0, 1] as const) {
      expect(ready[side][2400]).toBeCloseTo(plain[side][2400] as number, 6);
    }
    expect(ready[0][2400]).toBeCloseTo((ready[1][2400] as number) / 4, 6);
  });

  it("places a clip with effects once, not on the way into them as well", () => {
    const pan = () => 0.5;
    expect(bare(clip({ pan }), 1)).not.toHaveProperty("pan");
    expect(bare(clip({ pan, place: (t) => t }), 1)).not.toHaveProperty("pan");
  });

  it("is the same whatever size the pieces are", () => {
    const c = clip({ speed: 1.37, offset: 0.01, loop: true, end: 2, gain: (t) => 0.2 + t / 3 });
    const pcm = ramp(30000, 44100);
    const whole = run(c, 30000 / 44100, 2 * RATE, pcm);
    const pieces = run(c, 30000 / 44100, 2 * RATE, pcm, 977);
    let worst = 0;
    for (let i = 0; i < 2 * RATE; i++) {
      worst = Math.max(worst, Math.abs((whole[0][i] as number) - (pieces[0][i] as number)));
    }
    expect(worst).toBeLessThan(1e-4);
  });

  it("does not let a cut be heard where a clip goes on", () => {
    const pcm = sine(300, 44100);
    const whole = run(clip(), 1, RATE, pcm);
    const first = run(clip({ end: 0.4, joined: { start: false, end: true } }), 1, RATE, pcm);
    const rest = { start: 0.4, offset: 0.4, joined: { start: true, end: false } };
    const second = run(clip(rest), 1, RATE, pcm);
    let worst = 0;
    for (let i = 0; i < RATE; i++) {
      const sum = (first[0][i] as number) + (second[0][i] as number);
      worst = Math.max(worst, Math.abs(sum - (whole[0][i] as number)));
    }
    expect(worst).toBeLessThan(1e-4);
  });

  it("reads faster at higher speed, as tape does", () => {
    const out = run(clip({ speed: 2, end: 0.4 }), 1, RATE, ramp(RATE));
    expect(out[0][9600]).toBeCloseTo(19200 / RATE, 6);
    expect(out[0][20000]).toBe(0);
  });

  it("does not drift over an hour", () => {
    const c = clip({ end: 3600, loop: true, speed: 1.001 });
    const [last] = segments(c, 7, 3599 * RATE, 3599 * RATE + 10, RATE);
    expect(last?.position).toBeCloseTo((3599 * 1.001) % 7, 6);
  });

  /** The strongest difference from a sine of `hz`, or from silence, away from the ends. */
  const error = (out: Stereo, hz: number | null) => {
    let worst = 0;
    for (let i = 2000; i < out[0].length - 2000; i++) {
      const wanted = hz ? Math.sin((2 * Math.PI * hz * i) / RATE) : 0;
      worst = Math.max(worst, Math.abs((out[0][i] as number) - wanted));
    }
    return worst;
  };
  const sine = (hz: number, rate: number): Pcm => {
    const data = stereo(rate);
    for (let i = 0; i < rate; i++)
      data[0][i] = data[1][i] = Math.sin((2 * Math.PI * hz * i) / rate);
    return { data, from: 0, rate };
  };

  it.each([440, 5000, 12000, 18000])("changes 44.1 to 48 kHz cleanly at %i Hz", (hz) => {
    expect(error(run(clip(), 1, RATE, sine(hz, 44100)), hz)).toBeLessThan(0.0005);
  });

  it("does not fold high tones back when played faster", () => {
    const fast = clip({ speed: 2, end: 0.5 });
    expect(error(run(fast, 1, RATE / 2, sine(5000, RATE)), 10000)).toBeLessThan(0.0005);
    expect(error(run(fast, 1, RATE / 2, sine(16000, RATE)), null)).toBeLessThan(0.0005);
  });

  it("follows the volume curve", () => {
    const pcm = ramp(RATE);
    const out = run(clip({ gain: (t) => t }), 1, RATE, pcm);
    expect(out[0][24000]).toBeCloseTo(0.5 * 0.5, 3);
  });
});

describe("limiter", () => {
  const tone = (length: number, amplitude: (i: number) => number): Stereo => {
    const out = stereo(length);
    for (let i = 0; i < length; i++) {
      out[0][i] = out[1][i] = amplitude(i) * Math.sin(i / 17);
    }
    return out;
  };

  /** Runs a signal through in pieces, as the mixer does. */
  function limit(input: Stereo, size: number): Float32Array {
    const limiter = new Limiter(RATE);
    const out = new Float32Array(input[0].length);
    for (let at = 0; at < out.length; at += size) {
      const frames = Math.min(size, out.length - at);
      const end = at + frames + limiter.ahead;
      const piece: Stereo = [input[0].slice(at, end), input[1].slice(at, end)];
      out.set(limiter.process(piece, frames)[0], at);
    }
    return out;
  }

  it("leaves sound within full scale bit for bit", () => {
    const input = tone(20000, () => 1);
    expect(limit(input, 4096)).toEqual(input[0]);
  });

  it("never lets a sample past full scale, turns down smoothly and comes back", () => {
    const input = tone(RATE, (i) => (i > 10000 && i < 12000 ? 3 : 0.5));
    const out = limit(input, 4800);
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThanOrEqual(1);
    expect(peak).toBeGreaterThan(0.98);
    // Before the look-ahead reaches the burst, nothing is touched.
    expect(out.subarray(0, 9700)).toEqual(input[0].subarray(0, 9700));
    // Back to full volume within two seconds' worth of release.
    expect(out[RATE - 100]).toBeCloseTo(input[0][RATE - 100] as number, 2);
    expect(limit(input, 997)).toEqual(out);
  });
});

describe("files", () => {
  it("writes a WAV header and clamps samples", () => {
    const header = new DataView(wavHeader(2, RATE).buffer);
    expect(header.getUint32(4, true)).toBe(44);
    expect(header.getUint32(24, true)).toBe(RATE);
    expect(header.getUint32(40, true)).toBe(8);
    const bytes = wavSamples([new Float32Array([2, -0.5]), new Float32Array([-2, 0])]);
    const view = new DataView(bytes.buffer);
    expect([0, 2, 4, 6].map((at) => view.getInt16(at, true))).toEqual([32767, -32767, -16383, 0]);
  });

  it("outlines a file and reads columns of it", () => {
    const peaks: Peaks = {
      rate: 10,
      min: new Float32Array(10),
      max: new Float32Array(10),
      loaded: 10,
    };
    const data = new Float32Array(1000);
    data[250] = 0.5;
    data[800] = -0.75;
    addPeaks(peaks, [data, data], 0, 1000);
    expect(peaks.max[2]).toBe(0.5);
    expect(peaks.min[8]).toBe(-0.75);
    expect([...peakColumns(peaks, 0, 1, 2)]).toEqual([0, 0.5, -0.75, 0]);
  });
});
