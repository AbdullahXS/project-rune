import type { AudioClip } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { stereo } from "../src/audio/mix.ts";
import { type FileReader, isWarped, Warper } from "../src/audio/warp.ts";

const RATE = 48000;
const clip = (over: Partial<AudioClip>): AudioClip => ({
  id: "c",
  assetId: "a",
  start: 0,
  end: 4,
  offset: 0,
  speed: 1,
  loop: false,
  gain: () => 1,
  ...over,
});

/** A file made of a formula, silent outside `seconds`. */
const file = (sound: (t: number) => number, seconds = 10, rate = RATE): FileReader => ({
  rate,
  async read(from, to) {
    const data = stereo(to - from);
    for (let i = 0; i < to - from; i++) {
      const t = (from + i) / rate;
      data[0][i] = data[1][i] = t >= 0 && t < seconds ? sound(t) : 0;
    }
    return { data, from, rate };
  },
});
const tone = (hz: number) => (t: number) => 0.5 * Math.sin(2 * Math.PI * hz * t);
/** A voice of sorts: a low note with its overtones, gliding. */
const voice = (t: number) =>
  [1, 2, 3, 4, 5].reduce(
    (sum, k) => sum + (0.3 / k) * Math.sin(2 * Math.PI * k * (110 * t + 6 * Math.sin(t * 2))),
    0,
  );

const render = (c: AudioClip, f: FileReader, from: number, to: number, seconds = 10) =>
  new Warper().render(c, seconds, f, RATE, Math.round(from * RATE), Math.round(to * RATE));

/** Turns a second, from where the wave rises through zero. */
function pitch(data: Float32Array): number {
  const at: number[] = [];
  for (let i = 1; i < data.length; i++) {
    const [a, b] = [data[i - 1] as number, data[i] as number];
    if (a < 0 && b >= 0) at.push(i - 1 + a / (a - b));
  }
  return ((at.length - 1) * RATE) / ((at.at(-1) as number) - (at[0] as number));
}
const loudness = (data: Float32Array) =>
  Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);

describe("sound along a curve", () => {
  it("leaves clips of one speed to the plain mixer", () => {
    expect(isWarped(clip({ speed: 2 }))).toBe(false);
    expect(isWarped(clip({ keepPitch: true }))).toBe(false);
    expect(isWarped(clip({ keepPitch: true, speed: 2 }))).toBe(true);
    expect(isWarped(clip({ place: (t) => t }))).toBe(true);
  });

  it.each([false, true])(
    "at normal speed is the file itself, sample for sample (kept %s)",
    async (keepPitch) => {
      const got = await render(clip({ place: (t) => t + 1, keepPitch }), file(voice), 0.5, 2);
      const want = (await file(voice).read(1.5 * RATE, 3 * RATE)).data[0];
      let worst = 0;
      got[0].forEach((v, i) => {
        worst = Math.max(worst, Math.abs(v - (want[i] as number)));
      });
      expect(worst).toBeLessThan(1e-6);
    },
  );

  it("runs backwards", async () => {
    const got = await render(clip({ place: (t) => 5 - t }), file(voice), 1, 2);
    const want = (await file(voice).read(3 * RATE - 10, 4 * RATE + 10)).data[0];
    let worst = 0;
    got[0].forEach((v, i) => {
      worst = Math.max(worst, Math.abs(v - (want[RATE + 10 - i] as number)));
    });
    expect(worst).toBeLessThan(1e-4);
  });

  it("lets the pitch follow the speed, or keeps it", async () => {
    for (const speed of [0.5, 0.8, 1.25, 2, -1, -0.6]) {
      const place = (t: number) => 5 + (t - 1) * speed;
      const free = await render(clip({ place }), file(tone(220)), 1, 2);
      const kept = await render(clip({ place, keepPitch: true }), file(tone(220)), 1, 2);
      expect(pitch(free[0]), `free ${speed}`).toBeCloseTo(220 * Math.abs(speed), 0);
      expect(Math.abs(pitch(kept[0]) - 220), `kept ${speed}`).toBeLessThan(1);
    }
  });

  it("holds the loudness while the pitch is kept: no grain fights the next", async () => {
    for (const speed of [0.5, 0.75, 1.5, 2]) {
      const place = (t: number) => 1 + t * speed;
      const got = await render(clip({ place, keepPitch: true }), file(voice), 0, 3);
      const want = loudness((await file(voice).read(RATE, 4 * RATE)).data[0]);
      for (let at = 0; at < 3; at += 0.1) {
        const part = got[0].subarray(at * RATE, (at + 0.1) * RATE);
        expect(loudness(part) / want, `${speed} at ${at.toFixed(1)}`).toBeGreaterThan(0.8);
      }
    }
  });

  it("is silent at a standstill, without a click on the way there", async () => {
    // Slows down to nothing over a second, then stands.
    const place = (t: number) => (t < 1 ? 2 + t - (t * t) / 2 : 2.5);
    for (const keepPitch of [false, true]) {
      const got = await render(clip({ place, keepPitch }), file(tone(200)), 0, 2);
      expect(loudness(got[0].subarray(1.01 * RATE))).toBe(0);
      let step = 0;
      for (let i = 1; i < got[0].length; i++) {
        step = Math.max(step, Math.abs((got[0][i] as number) - (got[0][i - 1] as number)));
      }
      // The steepest place of the tone itself.
      expect(step).toBeLessThan(((2 * Math.PI * 200) / RATE) * 0.5 * 1.3);
    }
  });

  it("is the same whatever size the pieces are and wherever they begin", async () => {
    const place = (t: number) => 1 + t * t * 0.4;
    for (const keepPitch of [false, true]) {
      const c = clip({ place, keepPitch });
      const whole = await render(c, file(voice, 10, 44100), 0, 3);
      const warper = new Warper();
      for (const [from, to] of [
        [0, 30000],
        [30000, 30001],
        [30001, 100000],
        [7000, 9000],
      ] as const) {
        const part = await warper.render(c, 10, file(voice, 10, 44100), RATE, from, to);
        expect(part[0]).toEqual(whole[0].slice(from, to));
      }
    }
  });

  it("goes round in a loop", async () => {
    const c = clip({ place: (t) => 0.5 + t * 2, loop: true });
    const got = await render(c, file(tone(100), 1), 0, 2, 1);
    expect(loudness(got[0].subarray(RATE))).toBeGreaterThan(0.3);
  });

  it("is quick enough to play along", async () => {
    const began = performance.now();
    await render(clip({ place: (t) => t * 1.3, keepPitch: true }), file(voice), 0, 4);
    expect(performance.now() - began).toBeLessThan(4000);
  });
});
