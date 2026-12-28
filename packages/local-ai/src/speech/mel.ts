/** Sound as Whisper wants it: 80 bands on the mel scale, one column every 10 ms, for 30 s. */
export const RATE = 16000;
export const WINDOW = 30;
export const FRAMES = 3000;
export const BANDS = 80;
const SIZE = 400;
const HOP = 160;
const BINS = SIZE / 2 + 1;

/** Slaney's mel scale: even up to 1 kHz, logarithmic above. */
const toMel = (hz: number) =>
  hz < 1000 ? hz / (200 / 3) : 15 + Math.log(hz / 1000) / (Math.log(6.4) / 27);
const toHz = (mel: number) =>
  mel < 15 ? mel * (200 / 3) : 1000 * Math.exp((mel - 15) * (Math.log(6.4) / 27));

interface Band {
  first: number;
  weights: Float32Array;
}
function bands(): Band[] {
  const top = toMel(RATE / 2);
  const edge = Array.from({ length: BANDS + 2 }, (_, i) => toHz((top * i) / (BANDS + 1)));
  return Array.from({ length: BANDS }, (_, b) => {
    const [low, mid, high] = [edge[b] as number, edge[b + 1] as number, edge[b + 2] as number];
    const values = Array.from({ length: BINS }, (_, k) => {
      const f = (k * RATE) / SIZE;
      return (
        (Math.max(0, Math.min((f - low) / (mid - low), (high - f) / (high - mid))) * 2) /
        (high - low)
      );
    });
    const first = Math.max(
      0,
      values.findIndex((v) => v > 0),
    );
    const last = values.findLastIndex((v) => v > 0);
    return { first, weights: Float32Array.from(values.slice(first, last + 1)) };
  });
}

/** Fourier transform of any length: halves while it can, the odd rest by its definition. */
class Fourier {
  readonly n: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  constructor(n: number) {
    this.n = n;
    this.cos = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * i) / n));
    this.sin = Float64Array.from({ length: n }, (_, i) => -Math.sin((2 * Math.PI * i) / n));
  }
  /** `real` into `re` and `im`. */
  run(real: Float64Array, re: Float64Array, im: Float64Array): void {
    this.part(real, 0, 1, this.n, re, im, 0);
  }
  private part(
    x: Float64Array,
    from: number,
    step: number,
    n: number,
    re: Float64Array,
    im: Float64Array,
    to: number,
  ): void {
    if (n % 2) {
      for (let k = 0; k < n; k++) {
        let a = 0;
        let b = 0;
        for (let i = 0; i < n; i++) {
          const v = x[from + i * step] as number;
          const t = ((i * k) % n) * step;
          a += v * (this.cos[t] as number);
          b += v * (this.sin[t] as number);
        }
        re[to + k] = a;
        im[to + k] = b;
      }
      return;
    }
    const half = n / 2;
    this.part(x, from, step * 2, half, re, im, to);
    this.part(x, from + step, step * 2, half, re, im, to + half);
    for (let k = 0; k < half; k++) {
      const c = this.cos[k * step] as number;
      const s = this.sin[k * step] as number;
      const a = re[to + half + k] as number;
      const b = im[to + half + k] as number;
      const tr = a * c - b * s;
      const ti = a * s + b * c;
      re[to + half + k] = (re[to + k] as number) - tr;
      im[to + half + k] = (im[to + k] as number) - ti;
      re[to + k]! += tr;
      im[to + k]! += ti;
    }
  }
}

let made: { bands: Band[]; hann: Float64Array; fourier: Fourier } | null = null;

/** At most 30 s at 16 kHz; shorter sound is followed by silence. */
export function mel(samples: Float32Array): Float32Array {
  made ??= {
    bands: bands(),
    hann: Float64Array.from(
      { length: SIZE },
      (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE),
    ),
    fourier: new Fourier(SIZE),
  };
  const { hann, fourier } = made;
  const total = WINDOW * RATE;
  const at = (i: number) => {
    const m = i < 0 ? -i : i >= total ? 2 * total - 2 - i : i;
    return samples[m] ?? 0;
  };
  const out = new Float32Array(BANDS * FRAMES);
  const frame = new Float64Array(SIZE);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const power = new Float64Array(BINS);
  let top = -10;
  for (let t = 0; t < FRAMES; t++) {
    const start = t * HOP - SIZE / 2;
    if (start >= samples.length) {
      for (let b = 0; b < BANDS; b++) out[b * FRAMES + t] = -10;
      continue;
    }
    for (let i = 0; i < SIZE; i++) frame[i] = at(start + i) * (hann[i] as number);
    fourier.run(frame, re, im);
    for (let k = 0; k < BINS; k++) power[k] = (re[k] as number) ** 2 + (im[k] as number) ** 2;
    for (const [b, { first, weights }] of made.bands.entries()) {
      let sum = 0;
      for (let k = 0; k < weights.length; k++) {
        sum += (weights[k] as number) * (power[first + k] as number);
      }
      const v = Math.log10(Math.max(1e-10, sum));
      if (v > top) top = v;
      out[b * FRAMES + t] = v;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i] as number, top - 8) + 4) / 4;
  return out;
}
