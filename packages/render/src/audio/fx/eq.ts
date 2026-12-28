/** The equaliser: a chain of second-order filters whose response is that of the analogue ones. */
import type { EqBand } from "@rune/document";
import type { Stereo } from "../mix.ts";

/** b0, b1, b2, a1, a2 with a0 = 1. */
export type Biquad = readonly [number, number, number, number, number];

/** Numerator and denominator of the analogue filter in s, with its frequency at 1. */
function analogue({ kind, gain, q }: EqBand): { n: number[]; d: number[] } {
  const a = 10 ** (gain / 40);
  const root = Math.sqrt(a) / q;
  switch (kind) {
    case "lowcut":
      return { n: [0, 0, 1], d: [1, 1 / q, 1] };
    case "highcut":
      return { n: [1, 0, 0], d: [1, 1 / q, 1] };
    case "bell":
      return { n: [1, a / q, 1], d: [1, 1 / (a * q), 1] };
    case "lowshelf":
      return { n: [a * a, a * root, a], d: [1, root, a] };
    case "highshelf":
      return { n: [a, a * root, a * a], d: [a, root, 1] };
  }
}

/** Squared gain of a polynomial pair (rising powers of s) at s = iw. */
function power({ n, d }: { n: number[]; d: number[] }, w: number): number {
  const of = ([c0 = 0, c1 = 0, c2 = 0]: number[]) => (c0 - c2 * w * w) ** 2 + (c1 * w) ** 2;
  return of(n) / of(d);
}

/**
 * The usual design folds the whole analogue axis into the audible one, so bells near the top get
 * narrow and shelves too steep. Here the poles are carried over as they are and the zeros chosen so
 * that the gain is exact at three frequencies: 0, the filter's own and the highest there is (after
 * M. Vicanek, "Matched second order digital filters", 2016).
 */
export function design(band: EqBand, rate: number): Biquad {
  const w0 = (2 * Math.PI * Math.min(band.freq, rate * 0.49)) / rate;
  const h = analogue(band);
  const [d0, d1, d2] = h.d as [number, number, number];
  // Poles of d0 + d1 s + d2 s², s in units of w0.
  const wp = w0 * Math.sqrt(d0 / d2);
  const damping = d1 / (2 * Math.sqrt(d0 * d2));
  const r = Math.exp(-damping * wp);
  const a1 =
    damping <= 1
      ? -2 * r * Math.cos(Math.sqrt(1 - damping * damping) * wp)
      : -2 * r * Math.cosh(Math.sqrt(damping * damping - 1) * wp);
  const a2 = r * r;
  const [A0, A1, A2] = [(1 + a1 + a2) ** 2, (1 - a1 + a2) ** 2, -4 * a2];
  const B0 = A0 * power(h, 0);
  const B1 = A1 * power(h, Math.PI / w0);
  // Matched at the filter's own frequency, or below the top when that lies too close to it.
  const w = Math.min(w0, Math.PI * 0.85);
  const p1 = Math.sin(w / 2) ** 2;
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const B2 = (power(h, w / w0) * (A0 * p0 + A1 * p1 + A2 * p2) - B0 * p0 - B1 * p1) / p2;
  const [s0, s1] = [Math.sqrt(Math.max(0, B0)), Math.sqrt(Math.max(0, B1))];
  const sum = (s0 + s1) / 2;
  const b0 = (sum + Math.sqrt(Math.max(0, sum * sum + B2))) / 2;
  const b1 = (s0 - s1) / 2;
  const b2 = b0 > 1e-12 ? -B2 / (4 * b0) : 0;
  return [b0, b1, b2, a1, a2];
}

/** Gain in decibels of a filter at a frequency. */
export function gainOf([b0, b1, b2, a1, a2]: Biquad, freq: number, rate: number): number {
  const w = (2 * Math.PI * freq) / rate;
  const of = (x: number, y: number, z: number) =>
    (x + y * Math.cos(w) + z * Math.cos(2 * w)) ** 2 + (y * Math.sin(w) + z * Math.sin(2 * w)) ** 2;
  return 10 * Math.log10(Math.max(1e-12, of(b0, b1, b2) / of(1, a1, a2)));
}

export const analogueGain = (band: EqBand, freq: number) =>
  10 * Math.log10(Math.max(1e-12, power(analogue(band), freq / band.freq)));

/** Bands that change something. */
export const activeBands = (bands: readonly EqBand[]) =>
  bands.filter((b) => !b.off && (b.kind === "lowcut" || b.kind === "highcut" || b.gain !== 0));

export class Equaliser {
  private readonly filters: Biquad[];
  /** Two numbers per filter and channel. */
  private readonly state: Float64Array;

  constructor(bands: readonly EqBand[], rate: number) {
    this.filters = activeBands(bands).map((b) => design(b, rate));
    this.state = new Float64Array(this.filters.length * 4);
  }

  process(sound: Stereo): void {
    this.filters.forEach(([b0, b1, b2, a1, a2], k) => {
      sound.forEach((data, c) => {
        const at = k * 4 + c * 2;
        let s1 = this.state[at] as number;
        let s2 = this.state[at + 1] as number;
        for (let i = 0; i < data.length; i++) {
          const x = data[i] as number;
          const y = b0 * x + s1;
          s1 = b1 * x - a1 * y + s2;
          s2 = b2 * x - a2 * y;
          data[i] = y;
        }
        // Tails too small to hear would only slow the processor down.
        this.state[at] = Math.abs(s1) < 1e-20 ? 0 : s1;
        this.state[at + 1] = Math.abs(s2) < 1e-20 ? 0 : s2;
      });
    });
  }
}
