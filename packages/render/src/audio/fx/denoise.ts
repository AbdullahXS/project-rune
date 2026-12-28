/**
 * Noise reduction. What the noise is, is learned from the whole file; how much of each frequency is
 * let through follows Ephraim and Malah's log-spectral estimator (1985) with their decision-directed
 * memory, weighted by how likely something other than noise is there at all (Cohen, 2002). That
 * memory is what keeps the rest of the noise even, instead of the chirps ("musical noise") that
 * plain subtraction leaves.
 */
import type { Stereo } from "../mix.ts";
import { Fft } from "./fft.ts";

export const FRAME = 2048;
export const HOP = FRAME / 4;
const BINS = FRAME / 2 + 1;

/** Square root of a Hann window: used before and after, four frames deep it adds up to 2. */
const WINDOW = Float64Array.from({ length: FRAME }, (_, i) =>
  Math.sin((Math.PI * (i + 0.5)) / FRAME),
);

/** Powers per frequency of both channels together. */
function spectrum(fft: Fft, sound: Stereo, at: number, re: Float64Array, im: Float64Array) {
  for (let i = 0; i < FRAME; i++) {
    const w = WINDOW[i] as number;
    re[i] = (sound[0][at + i] ?? 0) * w;
    im[i] = (sound[1][at + i] ?? 0) * w;
  }
  fft.run(re, im);
}
/** Left and right went in as one complex signal: |L|² + |R|² = (|X(k)|² + |X(-k)|²) / 2. */
const powerAt = (re: Float64Array, im: Float64Array, k: number) => {
  const j = (FRAME - k) % FRAME;
  return (
    ((re[k] as number) ** 2 +
      (im[k] as number) ** 2 +
      (re[j] as number) ** 2 +
      (im[j] as number) ** 2) /
    2
  );
};

/** Collects frames of a file and tells its steady noise: power per frequency. */
export class NoiseProfile {
  private readonly fft = new Fft(FRAME);
  private readonly frames: Float32Array[] = [];

  /** Every frame of a piece; silence made by a computer says nothing about noise. */
  add(sound: Stereo): void {
    const re = new Float64Array(FRAME);
    const im = new Float64Array(FRAME);
    for (let at = 0; at + FRAME <= sound[0].length; at += FRAME / 2) {
      spectrum(this.fft, sound, at, re, im);
      const powers = new Float32Array(BINS);
      let sum = 0;
      for (let k = 0; k < BINS; k++) {
        powers[k] = powerAt(re, im, k);
        sum += powers[k] as number;
      }
      if (sum > 1e-7) this.frames.push(powers);
    }
  }

  /** Null when there was nothing to learn from. */
  finish(): Float64Array | null {
    const { frames } = this;
    if (frames.length < 8) return null;
    const out = new Float64Array(BINS);
    const column = new Float32Array(frames.length);
    // In each frequency something else is quiet at least part of the time, so the lower values
    // tell the noise however loud the rest is. Power of steady noise that is alike in both
    // channels is spread exponentially: a fifth lies below 0.223 of the mean and a tenth below
    // 0.105. Two channels with a noise of their own are spread less: 0.412 and 0.266.
    const at = (share: number) => column[Math.floor(frames.length * share)] as number;
    const spread: number[] = [];
    for (let k = 0; k < BINS; k++) {
      frames.forEach((f, i) => {
        column[i] = f[k] as number;
      });
      column.sort();
      out[k] = at(0.2);
      if (at(0.1) > 0) spread.push(at(0.2) / at(0.1));
    }
    spread.sort((a, b) => a - b);
    const middle = spread[spread.length >> 1] ?? 2.12;
    const apart = Math.min(1, Math.max(0, (2.12 - middle) / (2.12 - 1.55)));
    const share = 0.223 + apart * (0.412 - 0.223);
    for (let k = 0; k < BINS; k++) out[k] = (out[k] as number) / share;
    // Neighbours are alike in noise; the mean of a few steadies the estimate.
    const smooth = new Float64Array(BINS);
    for (let k = 0; k < BINS; k++) {
      let sum = 0;
      let n = 0;
      for (let j = Math.max(0, k - 3); j <= Math.min(BINS - 1, k + 3); j++, n++) {
        sum += out[j] as number;
      }
      smooth[k] = sum / n;
    }
    return smooth;
  }
}

/** Exponential integral E1, to about seven digits (Abramowitz and Stegun 5.1.53 and 5.1.56). */
function e1(x: number): number {
  if (x < 1) {
    return (
      -Math.log(x) -
      0.57721566 +
      x * (0.99999193 + x * (-0.24991055 + x * (0.05519968 + x * (-0.00976004 + x * 0.00107857))))
    );
  }
  const n = x * (x * (x * (x + 8.5733287401) + 18.059016973) + 8.6347608925) + 0.2677737343;
  const d = x * (x * (x * (x + 9.5733223454) + 25.6329561486) + 21.0996530827) + 3.9584969228;
  return (n / d) * (Math.exp(-x) / x);
}
/** exp(E1(v) / 2) read from a table: it is needed for every frequency of every frame. */
const TABLE = Float64Array.from({ length: 1401 }, (_, i) => Math.exp(e1(10 ** (i / 200 - 5)) / 2));
const lift = (v: number) =>
  v >= 100
    ? 1
    : (TABLE[Math.max(0, Math.round((Math.log10(Math.max(v, 1e-5)) + 5) * 200))] as number);

/** Share of the last frame's estimate in the next one's signal-to-noise ratio. */
const MEMORY = 0.98;

export class Denoiser {
  private readonly fft = new Fft(FRAME);
  private readonly noise: Float64Array;
  private readonly floor: number;
  /** Clean power over noise of the last frame. */
  private readonly last: Float64Array;
  private readonly likely: Float64Array;
  private readonly re = new Float64Array(FRAME);
  private readonly im = new Float64Array(FRAME);
  private readonly gain = new Float64Array(BINS);

  constructor(noise: Float64Array, amount: number) {
    this.noise = noise;
    this.floor = 10 ** (-amount / 20);
    this.last = new Float64Array(BINS);
    this.likely = new Float64Array(BINS).fill(0.5);
  }

  /** Adds the frame of `input` at `at` to `out` at `to`; frames follow each other by `HOP`. */
  frame(input: Stereo, at: number, out: Stereo, to: number): void {
    const { re, im, gain, last, likely, floor } = this;
    spectrum(this.fft, input, at, re, im);
    for (let k = 0; k < BINS; k++) {
      const noise = Math.max(1e-12, this.noise[k] as number);
      const post = Math.min(1e5, powerAt(re, im, k) / noise);
      const prior = Math.max(
        0.003,
        MEMORY * (last[k] as number) + (1 - MEMORY) * Math.max(0, post - 1),
      );
      const wiener = prior / (1 + prior);
      const v = wiener * post;
      const through = Math.min(1, wiener * lift(v));
      last[k] = through * through * post;
      // How likely more than noise is here, at an assumed 15 dB when it is.
      const ratio = Math.exp(Math.min(50, (post * 31.6) / 32.6)) / 32.6;
      const now = ratio / (1 + ratio);
      likely[k] = 0.8 * (likely[k] as number) + 0.2 * now;
      const p = Math.max(wiener, Math.min(now, likely[k] as number));
      gain[k] = through ** p * floor ** (1 - p);
    }
    for (let k = 0; k < BINS; k++) {
      // Single frequencies that open alone are what one hears as chirps.
      const near =
        ((gain[Math.max(0, k - 1)] as number) + (gain[Math.min(BINS - 1, k + 1)] as number)) / 2;
      const g = Math.max(floor, Math.min(gain[k] as number, 2 * near + floor));
      re[k] = (re[k] as number) * g;
      im[k] = (im[k] as number) * g;
      const j = FRAME - k;
      if (k > 0 && j > k) {
        re[j] = (re[j] as number) * g;
        im[j] = (im[j] as number) * g;
      }
    }
    // Back: the two parts exchanged.
    this.fft.run(im, re);
    const length = out[0].length;
    for (let i = 0; i < FRAME; i++) {
      const j = to + i;
      if (j < 0 || j >= length) continue;
      const w = (WINDOW[i] as number) / (2 * FRAME);
      out[0][j] = (out[0][j] as number) + (re[i] as number) * w;
      out[1][j] = (out[1][j] as number) + (im[i] as number) * w;
    }
  }
}
