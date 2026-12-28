import type { EqBand } from "@rune/document";
import type { AudioClip } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { Chain, type Dry } from "../src/audio/fx/chain.ts";
import { Compressor, curve, makeupOf } from "../src/audio/fx/compressor.ts";
import { FRAME, NoiseProfile } from "../src/audio/fx/denoise.ts";
import { analogueGain, design, Equaliser, gainOf } from "../src/audio/fx/eq.ts";
import { Fft } from "../src/audio/fx/fft.ts";
import { bare, type Stereo, segments, stereo } from "../src/audio/mix.ts";

const RATE = 48000;
const make = (n: number, f: (i: number) => number): Stereo => {
  const l = Float32Array.from({ length: n }, (_, i) => f(i));
  return [l, l.slice()];
};
/** Of a finished sound, silence around it. */
const dryOf =
  (s: Stereo): Dry =>
  async (from, to) => {
    const out = stereo(to - from);
    const a = Math.max(0, from);
    const b = Math.min(s[0].length, to);
    if (b > a) for (const c of [0, 1] as const) out[c].set(s[c].subarray(a, b), a - from);
    return out;
  };
const db = (v: number) => 10 * Math.log10(v);
const power = (x: ArrayLike<number>, from = 0, to = x.length) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += (x[i] as number) ** 2;
  return sum / (to - from);
};

function randoms(seed: number) {
  let s = seed;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}
const normal = (random: () => number) =>
  Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());

describe("equaliser", () => {
  /** The cookbook design most programs use. */
  const cookbook = ({ freq, gain, q }: EqBand) => {
    const w = (2 * Math.PI * freq) / RATE;
    const a = 10 ** (gain / 40);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha / a;
    const c = (-2 * Math.cos(w)) / a0;
    return [(1 + alpha * a) / a0, c, (1 - alpha * a) / a0, c, (1 - alpha / a) / a0] as const;
  };

  it("sounds like the analogue one up to the highest notes", () => {
    const band: EqBand = { kind: "bell", freq: 12000, gain: 12, q: 1 };
    let ours = 0;
    let usual = 0;
    for (let f = 40; f <= 20000; f *= 1.03) {
      const want = analogueGain(band, f);
      ours = Math.max(ours, Math.abs(gainOf(design(band, RATE), f, RATE) - want));
      usual = Math.max(usual, Math.abs(gainOf(cookbook(band), f, RATE) - want));
    }
    console.info(`bell at 12 kHz, worst error: ours ${ours} dB, cookbook ${usual} dB`);
    expect(ours).toBeLessThan(1);
    expect(usual).toBeGreaterThan(ours * 3);
  });

  it("is close for every kind and stays stable at the limits", () => {
    for (const kind of ["lowcut", "lowshelf", "bell", "highshelf", "highcut"] as const) {
      for (const [freq, gain, q] of [
        [100, 9, 0.7],
        [1000, -12, 2],
        [5000, 6, 0.7],
      ] as const) {
        const band = { kind, freq, gain, q };
        for (const f of [50, 200, 1000, 4000, 10000]) {
          const want = Math.max(-40, analogueGain(band, f));
          const got = Math.max(-40, gainOf(design(band, RATE), f, RATE));
          expect(Math.abs(got - want), `${kind} ${freq} at ${f}`).toBeLessThan(1);
        }
      }
      for (const freq of [20, 20000])
        for (const gain of [-24, 24])
          for (const q of [0.1, 18]) {
            const filter = design({ kind, freq, gain, q }, 44100);
            expect(filter.every(Number.isFinite)).toBe(true);
            expect(Math.abs(filter[4])).toBeLessThan(1);
            expect(Math.abs(filter[3])).toBeLessThan(1 + filter[4]);
          }
    }
  });

  it("changes a tone by what it says", () => {
    const tone = make(RATE, (i) => 0.1 * Math.sin((2 * Math.PI * 1000 * i) / RATE));
    const before = power(tone[0], RATE / 2);
    new Equaliser([{ kind: "bell", freq: 1000, gain: 6, q: 1 }], RATE).process(tone);
    expect(db(power(tone[0], RATE / 2) / before)).toBeCloseTo(6, 1);
  });
});

describe("compressor", () => {
  const settings = { threshold: -20, ratio: 4, attack: 5, release: 100, knee: 6, makeup: 0 };

  it("follows its curve once it has settled", () => {
    expect(curve(settings, -40)).toBe(-40);
    expect(curve(settings, 0)).toBe(-15);
    const steady = make(RATE, () => 0.5);
    new Compressor(settings, RATE).process(steady);
    expect(20 * Math.log10(steady[0].at(-1) as number)).toBeCloseTo(curve(settings, -6.0206), 1);
    expect(makeupOf({ ...settings, makeup: undefined })).toBeCloseTo(7.5, 1);
  });

  it("does not roughen low tones as the simple one does", () => {
    // Power in the overtones of a 50 Hz tone that is pressed hard.
    const overtones = (x: Float32Array) => {
      const n = RATE;
      const at = x.length - n;
      let [own, rest] = [0, 0];
      for (let h = 1; h <= 20; h++) {
        let [re, im] = [0, 0];
        for (let i = 0; i < n; i++) {
          const p = (2 * Math.PI * 50 * h * i) / RATE;
          re += (x[at + i] as number) * Math.cos(p);
          im += (x[at + i] as number) * Math.sin(p);
        }
        if (h === 1) own = re * re + im * im;
        else rest += re * re + im * im;
      }
      return Math.sqrt(rest / own) * 100;
    };
    const tone = () => make(2 * RATE, (i) => 0.8 * Math.sin((2 * Math.PI * 50 * i) / RATE));
    const ours = tone();
    new Compressor(settings, RATE).process(ours);
    // One smoothing filter on the level itself, switched between attack and release.
    const simple = tone();
    const [attack, release] = [5, 100].map((ms) => Math.exp(-1000 / (ms * RATE))) as [
      number,
      number,
    ];
    let level = 0;
    for (let i = 0; i < simple[0].length; i++) {
      const x = Math.abs(simple[0][i] as number);
      const k = x > level ? attack : release;
      level = k * level + (1 - k) * x;
      const l = 20 * Math.log10(Math.max(1e-6, level));
      simple[0][i] = (simple[0][i] as number) * 10 ** ((curve(settings, l) - l) / 20);
    }
    const [a, b] = [overtones(ours[0]), overtones(simple[0])];
    console.info(`distortion of a 50 Hz tone: ours ${a} %, simple ${b} %`);
    expect(a).toBeLessThan(b);
  });
});

describe("noise reduction", { timeout: 60_000 }, () => {
  it("transforms there and back", () => {
    const fft = new Fft(64);
    const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.7) + (i % 5));
    const im = Float64Array.from({ length: 64 }, (_, i) => i % 3);
    const [a, b] = [re.slice(), im.slice()];
    fft.run(re, im);
    fft.run(im, re);
    for (let i = 0; i < 64; i++) {
      expect((re[i] as number) / 64).toBeCloseTo(a[i] as number, 10);
      expect((im[i] as number) / 64).toBeCloseTo(b[i] as number, 10);
    }
  });

  /** Syllables with a moving pitch and overtones, and pauses between them. */
  const seconds = 8;
  const voice = make(seconds * RATE, (i) => {
    const t = i / RATE;
    const on = Math.max(0, Math.sin(2 * Math.PI * 1.6 * t)) ** 0.7 * (t % 2.5 < 1.7 ? 1 : 0);
    const phase = 2 * Math.PI * (130 * t - 4 * Math.cos(2 * Math.PI * 0.8 * t));
    let v = 0;
    for (let h = 1; h <= 24; h++)
      v += Math.sin(phase * h) / (h * (1 + ((h * 130 - 700) / 900) ** 2) + 1);
    return 0.12 * on * v;
  });
  const silent = (i: number) => (i / RATE) % 2.5 > 1.8 && (i / RATE) % 2.5 < 2.4;
  /** Hiss that falls towards the top and a hum: a fan in the room. */
  const noise = (() => {
    const r = randoms(424242);
    let low = 0;
    return make(seconds * RATE, (i) => {
      low = 0.9 * low + 0.1 * normal(r);
      return 0.02 * low + 0.0015 * normal(r) + 0.003 * Math.sin((2 * Math.PI * 100 * i) / RATE);
    });
  })();
  const noisy = make(seconds * RATE, (i) => (voice[0][i] as number) + (noise[0][i] as number));

  const learned = () => {
    const p = new NoiseProfile();
    p.add(noisy);
    return p.finish() as Float64Array;
  };

  /** Plain subtraction of the same noise, as in a first textbook. */
  function subtract(input: Stereo, profile: Float64Array, floor: number): Float32Array {
    const fft = new Fft(FRAME);
    const out = new Float32Array(input[0].length);
    const w = Float64Array.from({ length: FRAME }, (_, i) =>
      Math.sin((Math.PI * (i + 0.5)) / FRAME),
    );
    for (let at = 0; at + FRAME <= out.length; at += FRAME / 4) {
      const re = Float64Array.from(w, (v, i) => v * (input[0][at + i] as number));
      const im = new Float64Array(FRAME);
      fft.run(re, im);
      for (let k = 0; k < FRAME; k++) {
        const p = 2 * ((re[k] as number) ** 2 + (im[k] as number) ** 2);
        const g = Math.max(
          floor,
          Math.sqrt(Math.max(0, 1 - (profile[Math.min(k, FRAME - k)] as number) / p)),
        );
        re[k] = (re[k] as number) * g;
        im[k] = (im[k] as number) * g;
      }
      fft.run(im, re);
      for (let i = 0; i < FRAME; i++) {
        out[at + i] =
          (out[at + i] as number) + ((re[i] as number) * (w[i] as number)) / (2 * FRAME);
      }
    }
    return out;
  }

  /**
   * How much single tones stand out of what is left in the pauses: the spread of its power over
   * time and frequency, 1 for even noise. Chirps make it large.
   */
  function unevenness(x: Float32Array): number {
    const fft = new Fft(1024);
    let sum = 0;
    let count = 0;
    const sums = new Float64Array(400);
    const squares = new Float64Array(400);
    for (let at = 0; at + 1024 < x.length; at += 512) {
      if (!silent(at) || !silent(at + 1024)) continue;
      const re = Float64Array.from(
        { length: 1024 },
        (_, i) => (x[at + i] as number) * Math.sin((Math.PI * (i + 0.5)) / 1024),
      );
      const im = new Float64Array(1024);
      fft.run(re, im);
      for (let k = 10; k < 400; k++) {
        const p = (re[k] as number) ** 2 + (im[k] as number) ** 2;
        sums[k] = (sums[k] as number) + p;
        squares[k] = (squares[k] as number) + p * p;
      }
      count++;
    }
    for (let k = 10; k < 400; k++) {
      const mean = (sums[k] as number) / count;
      sum += (squares[k] as number) / count / mean ** 2 - 1;
    }
    return sum / 390;
  }
  const pauses = (x: ArrayLike<number>) => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < x.length; i++)
      if (silent(i)) {
        sum += (x[i] as number) ** 2;
        n++;
      }
    return sum / n;
  };
  const error = (x: Float32Array) => {
    let sum = 0;
    for (let i = RATE / 2; i < x.length - RATE / 2; i++)
      sum += ((x[i] as number) - (voice[0][i] as number)) ** 2;
    return sum / (x.length - RATE);
  };

  it("finds the noise under a voice", () => {
    const p = new NoiseProfile();
    p.add(noise);
    const alone = p.finish() as Float64Array;
    const under = learned();
    // Where there is hiss, within 3 dB although somebody speaks most of the time.
    let off = 0;
    for (let k = 40; k < 900; k++) off += Math.abs(db((under[k] as number) / (alone[k] as number)));
    expect(off / 860).toBeLessThan(3);
  });

  it("lowers it evenly, without the chirps plain subtraction leaves", async () => {
    const profile = learned();
    const chain = new Chain({ noise: { amount: 18 } }, RATE, profile);
    const [ours] = await chain.render(dryOf(noisy), 0, seconds * RATE);
    const plain = subtract(noisy, profile, 10 ** (-18 / 20));
    const table = {
      before: { snr: db(power(voice[0]) / error(noisy[0])), uneven: unevenness(noisy[0]) },
      ours: {
        snr: db(power(voice[0]) / error(ours)),
        lower: db(pauses(noisy[0]) / pauses(ours)),
        uneven: unevenness(ours),
      },
      plain: {
        snr: db(power(voice[0]) / error(plain)),
        lower: db(pauses(noisy[0]) / pauses(plain)),
        uneven: unevenness(plain),
      },
    };
    console.info(JSON.stringify(table));
    expect(table.ours.lower).toBeGreaterThan(12);
    expect(table.ours.snr).toBeGreaterThan(table.before.snr + 3);
    expect(table.ours.uneven).toBeLessThan(table.before.uneven * 2);
    expect(table.plain.uneven).toBeGreaterThan(table.ours.uneven * 2);
  });

  it("sounds the same from the middle as from the start, in any pieces", async () => {
    const fx = {
      noise: { amount: 18 },
      eq: { bands: [{ kind: "lowcut" as const, freq: 80, gain: 0, q: 0.707 }] },
      comp: { threshold: -24, ratio: 3, attack: 8, release: 150, knee: 8 },
    };
    const profile = learned();
    const dry = dryOf(noisy);
    const [whole] = await new Chain(fx, RATE, profile).render(dry, 0, 4 * RATE);
    const from = 2 * RATE + 77;
    const pieces = new Chain(fx, RATE, profile);
    let [worst, signal] = [0, 0];
    // Each piece also asks for a little of the next, as the limiter does.
    for (let at = from; at < 3 * RATE; at += 9600) {
      const [part] = await pieces.render(dry, at, at + 9600 + 240);
      part.forEach((v, i) => {
        worst = Math.max(worst, Math.abs(v - (whole[at + i] as number)));
        signal = Math.max(signal, Math.abs(v));
      });
    }
    console.info(
      `from the middle: off by at most ${20 * Math.log10(worst / signal)} dB of the peak`,
    );
    expect(worst / signal).toBeLessThan(0.01);
  });
});

describe("the clip under its effects", () => {
  const clip: AudioClip = {
    id: "c",
    assetId: "a",
    start: 2,
    end: 3,
    offset: 1,
    speed: 2,
    loop: false,
    gain: () => 0.5,
  };
  it("reaches back and forth as far as the file goes", () => {
    const b = bare(clip, 10);
    expect([b.start, b.end, b.offset]).toEqual([1.5, 6.5, 0]);
    expect(segments(b, 10, 2 * RATE, 2 * RATE + 10, RATE)[0]?.position).toBeCloseTo(1, 9);
    const l = bare({ ...clip, loop: true }, 10);
    expect(segments(l, 10, 2 * RATE, 2 * RATE + 10, RATE)[0]?.position).toBeCloseTo(1, 3);
  });
});
