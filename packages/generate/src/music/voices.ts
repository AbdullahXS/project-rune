/**
 * The instruments: each one makes a single note as samples. Nothing is recorded; strings, bars and
 * skins are calculated. A note is made once for its pitch, strength and length and then used again.
 */
import { type Random, random } from "../random.ts";
import { hertz } from "./theory.ts";

export const RATE = 44100;
/** One channel, or two when the sound is wide by itself. */
export type Sample = [Float32Array] | [Float32Array, Float32Array];
/** `hold` is how long it is pressed, in seconds; `v` how strongly, 0..1. */
export type Voice = (note: number, hold: number, v: number, r: Random) => Sample;

const TAU = Math.PI * 2;
const buffer = (seconds: number) => new Float32Array(Math.max(1, Math.ceil(seconds * RATE)));

/** Adds a sine that dies away; two multiplications for each sample instead of a sine. */
function ring(out: Float32Array, hz: number, gain: number, life: number, phase = 0) {
  if (hz >= RATE / 2.2 || gain === 0) return;
  const w = (TAU * hz) / RATE;
  const k = 2 * Math.cos(w);
  const fall = Math.exp(-1 / (life * RATE));
  let a = Math.sin(phase - w);
  let b = Math.sin(phase - 2 * w);
  let g = gain;
  const end = Math.min(out.length, Math.ceil(life * 7.5 * RATE));
  for (let i = 0; i < end; i++) {
    const s = k * a - b;
    b = a;
    a = s;
    out[i] = (out[i] as number) + s * g;
    g *= fall;
  }
}
/** Fades the first moment in and lets go after `hold`. */
function shape(out: Float32Array, attack: number, hold: number, release: number) {
  const a = Math.max(1, attack * RATE);
  const h = hold * RATE;
  const rel = Math.max(1, release * RATE);
  for (let i = 0; i < out.length; i++) {
    let g = i < a ? 0.5 - 0.5 * Math.cos((Math.PI * i) / a) : 1;
    if (i > h) g *= Math.exp((-4.6 * (i - h)) / rel);
    if (i > out.length - 220) g *= (out.length - i) / 220;
    out[i] = (out[i] as number) * g;
  }
  return out;
}
/** A saw without the harshness of steps. */
function saw(phase: number, step: number) {
  let v = 2 * phase - 1;
  if (phase < step) {
    const t = phase / step;
    v -= t + t - t * t - 1;
  } else if (phase > 1 - step) {
    const t = (phase - 1) / step;
    v -= t * t + t + t + 1;
  }
  return v;
}
/** A filter that stays calm at every setting; gives what is below, around and above `hz`. */
export class Filter {
  private a = 0;
  private b = 0;
  low = 0;
  band = 0;
  high = 0;
  private g = 0;
  private k = 1;
  private n = 1;
  set(hz: number, q = 0.7) {
    this.g = Math.tan((Math.PI * Math.min(hz, RATE * 0.45)) / RATE);
    this.k = 1 / q;
    this.n = 1 / (1 + this.g * (this.g + this.k));
    return this;
  }
  run(x: number) {
    const v3 = x - this.b;
    const v1 = this.n * (this.a + this.g * v3);
    const v2 = this.b + this.g * v1;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.band = v1;
    this.high = x - this.k * v1 - v2;
    return v2;
  }
}
/** All notes of an instrument come out equally strong before the mix. */
function level(sample: Sample, to: number): Sample {
  let peak = 0;
  for (const c of sample) for (const x of c) peak = Math.max(peak, Math.abs(x));
  const g = peak > 0 ? to / peak : 0;
  for (const c of sample) for (let i = 0; i < c.length; i++) c[i] = (c[i] as number) * g;
  return sample;
}

// ── keys ──────────────────────────────────────────────────────────────────────

/** A piano: strings that are a little too stiff, a felt hammer, two strings that drift apart. */
const piano =
  (bright: number, knock: number): Voice =>
  (note, hold, v, r) => {
    const hz = hertz(note);
    const life = 3.4 * 2 ** ((60 - note) / 17);
    const out = buffer(Math.min(hold + 0.5, life * 3) + 0.05);
    const stiff = 0.00035 * 2 ** ((note - 60) / 14);
    const edge = bright * (0.45 + v * 0.9);
    for (let n = 1; n <= 14; n++) {
      const partial = hz * n * Math.sqrt(1 + stiff * n * n);
      // The hammer meets the string at an eighth of its length.
      const at = Math.abs(Math.sin((Math.PI * n) / 8.3)) + 0.12;
      const g = (at / n ** 1.15) * Math.exp((-(n - 1) * 0.34) / edge);
      const l = life / (1 + (n - 1) * 0.42);
      ring(out, partial * 1.0004, g * 0.62, l * 0.45, r() * 6);
      ring(out, partial * 0.9997, g * 0.38, l * 1.5, r() * 6);
    }
    const felt = new Filter().set(260 + bright * 500, 0.8);
    const taps = Math.min(out.length, RATE * 0.05);
    for (let i = 0; i < taps; i++)
      out[i] = (out[i] as number) + felt.run(r() * 2 - 1) * knock * Math.exp(-i / 420);
    shape(out, 0.003, hold, 0.32);
    return level([out], 0.35 + v * 0.65);
  };

/** An electric piano: a tine whose bell dies faster than its body. */
const tines: Voice = (note, hold, v) => {
  const hz = hertz(note);
  const out = buffer(Math.min(hold + 0.35, 5));
  const step = (TAU * hz) / RATE;
  const life = 2.6 * 2 ** ((60 - note) / 24);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const bell = Math.sin(step * 14 * i) * 0.16 * v * Math.exp(-t * 11);
    const growl = Math.sin(step * i + bell) * (0.35 + v * 1.25) * Math.exp(-t * 1.9);
    out[i] = Math.sin(step * i + growl) * Math.exp(-t / life) + bell * 0.25;
  }
  shape(out, 0.002, hold, 0.22);
  return level([out], 0.4 + v * 0.6);
};

/** Pipes, or drawbars: whole multiples, steady. */
const pipes =
  (
    stops: readonly (readonly [number, number])[],
    attack: number,
    release: number,
    sway = 0,
  ): Voice =>
  (note, hold, v, r) => {
    const hz = hertz(note);
    const make = (drift: number) => {
      const out = buffer(hold + release + 0.02);
      const chiff = new Filter().set(Math.min(7000, hz * 5), 1.4);
      const w = ((TAU * hz) / RATE) * (1 + drift * 0.0009);
      if (sway) {
        const turns = stops.map(([n, g]) => ({ n, g, p: r() * 6 }));
        let bend = 1;
        for (let i = 0; i < out.length; i++) {
          if (i % 16 === 0) bend = 1 + sway * Math.sin((TAU * 5.4 * i) / RATE + drift * 3);
          let s = 0;
          for (const o of turns) {
            o.p += w * o.n * bend;
            if (hz * o.n < 14000) s += Math.sin(o.p) * o.g;
          }
          out[i] = s;
        }
      } else for (const [n, g] of stops) ring(out, (w * n * RATE) / TAU, g, 1e5, r() * 6);
      for (let i = 0; i < Math.min(out.length, RATE * 0.12); i++)
        out[i] = (out[i] as number) + chiff.run(r() * 2 - 1) * 0.12 * Math.exp((-28 * i) / RATE);
      return shape(out, attack, hold, release);
    };
    return level([make(-1), make(1)], 0.45 + v * 0.55);
  };

// ── strings that are plucked ──────────────────────────────────────────────────

/** A string: a burst of noise goes round and round and loses its edge each time. */
const string =
  (o: { soft: number; life: number; at: number; body: number }): Voice =>
  (note, hold, v, r) => {
    const hz = hertz(note);
    const out = buffer(Math.min(hold + 0.25, o.life * 2.2));
    // Half a sample goes to the averaging, the rest of the fraction to an all-pass.
    const whole = RATE / hz - 0.5;
    const size = Math.floor(whole - 0.2);
    const part = whole - size;
    const c = (1 - part) / (1 + part);
    const line = new Float32Array(size);
    const tone = new Filter().set(900 + (1 - o.soft) * 6500 * (0.35 + v * 0.65), 0.6);
    for (let i = 0; i < size; i++) line[i] = tone.run(r() * 2 - 1);
    // Where it is plucked: that place cannot swing.
    const gap = Math.max(1, Math.round(size * o.at));
    const start = line.map((x, i) => x - (line[(i + size - gap) % size] as number) * 0.9);
    line.set(start);
    const keep = Math.min(0.9995, Math.exp(-size / RATE / o.life) * 1.0003);
    let last = 0;
    let ax = 0;
    let ay = 0;
    let mean = 0;
    const box = new Filter().set(190, 1.6);
    const wood = new Filter().set(420, 1.3);
    for (let i = 0; i < out.length; i++) {
      const j = i % size;
      const x = line[j] as number;
      const soft = (x * (0.5 + (1 - o.soft) * 0.2) + last * (0.5 - (1 - o.soft) * 0.2)) * keep;
      last = x;
      const y = c * soft + ax - c * ay;
      ax = soft;
      ay = y;
      line[j] = y;
      mean += (x - mean) * 0.0008;
      const s = x - mean;
      box.run(s);
      wood.run(s);
      out[i] = s + (box.band * 0.7 + wood.band * 0.4) * o.body;
    }
    shape(out, 0.001, hold, 0.16);
    return level([out], 0.35 + v * 0.65);
  };

// ── bars, bells and glass ─────────────────────────────────────────────────────

const struck =
  (parts: readonly (readonly [number, number, number])[], knock: number, fall = 24): Voice =>
  (note, _hold, v, r) => {
    const hz = hertz(note);
    const stretch = 2 ** ((72 - note) / fall);
    const longest = Math.max(...parts.map((p) => p[2])) * stretch;
    const out = buffer(Math.min(6, longest * 5) + 0.02);
    for (const [n, g, life] of parts)
      ring(out, hz * n, n > 1.5 ? g * (0.4 + v * 0.6) : g, life * stretch, r() * 0.4);
    const f = new Filter().set(1800, 1);
    for (let i = 0; i < Math.min(out.length, 900); i++)
      out[i] = (out[i] as number) + f.run(r() * 2 - 1) * knock * v * Math.exp(-i / 160);
    shape(out, 0.0012, 99, 0.1);
    return level([out], 0.35 + v * 0.65);
  };

// ── what is bowed, blown or held ──────────────────────────────────────────────

interface Wide {
  /** Voices on each side and how far they are apart, in cents. */
  voices: number;
  cents: number;
  attack: number;
  release: number;
  /** The filter: from, to, how long it takes to open, and its edge. */
  dark: number;
  light: number;
  open: number;
  q?: number;
  vibrato?: number;
  air?: number;
  /** Two peaks, for something like a throat. */
  vowel?: readonly [number, number];
  square?: boolean;
}
/** Many saws a little out of tune through a filter that opens. */
const wide =
  (o: Wide): Voice =>
  (note, hold, v, r) => {
    const hz = hertz(note);
    const side = (s: number) => {
      const out = buffer(hold + o.release + 0.02);
      const f = new Filter();
      const throat = o.vowel?.map((h) => new Filter().set(h, 5));
      const voices = Array.from({ length: o.voices }, (_, i) => ({
        p: r(),
        k:
          2 **
          (((i / Math.max(1, o.voices - 1) - 0.5) * 2 * o.cents + s * 1.7 + r.range(-1, 1)) / 1200),
        w: r.range(4.6, 5.6),
        d: r() * 6,
        s: 0,
      }));
      let cut = 0;
      for (let i = 0; i < out.length; i++) {
        const t = i / RATE;
        if (i % 16 === 0) {
          const open = 1 - Math.exp(-t / Math.max(0.001, o.open));
          const shut = t > hold ? Math.exp((-(t - hold) * 3) / o.release) : 1;
          cut = (o.dark + (o.light - o.dark) * open * (0.4 + v * 0.6)) * (0.3 + 0.7 * shut);
          f.set(Math.max(80, cut + hz * 0.6), o.q ?? 0.7);
        }
        let x = 0;
        for (const u of voices) {
          if (i % 16 === 0) {
            const bend = o.vibrato
              ? 1 + o.vibrato * Math.min(1, t / 0.7) * Math.sin(TAU * u.w * t + u.d)
              : 1;
            u.s = ((hz * u.k) / RATE) * bend;
          }
          const step = u.s;
          u.p += step;
          if (u.p >= 1) u.p -= 1;
          x += o.square ? saw(u.p, step) - saw((u.p + 0.5) % 1, step) : saw(u.p, step);
        }
        if (o.air) x += (r() * 2 - 1) * o.air;
        f.run(x / o.voices);
        let y = f.low;
        if (throat) {
          for (const h of throat) h.run(y);
          y = y * 0.25 + throat.reduce((sum, h) => sum + h.band, 0);
        }
        out[i] = y;
      }
      return shape(out, o.attack, hold, o.release);
    };
    return level([side(-1), side(1)], 0.4 + v * 0.6);
  };

/** A wooden flute: almost only one tone, breath, and a slow start of the vibrato. */
const flute: Voice = (note, hold, v, r) => {
  const hz = hertz(note);
  const out = buffer(hold + 0.25);
  const breath = new Filter().set(hz * 2, 2.5);
  let p = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const sway = Math.sin(TAU * 4.9 * t) * Math.min(1, Math.max(0, t - 0.25) * 1.6);
    p += ((TAU * hz) / RATE) * (1 + sway * 0.0035) * (1 - 0.012 * Math.exp(-t * 26));
    breath.run(r() * 2 - 1);
    out[i] =
      (Math.sin(p) + 0.22 * Math.sin(2 * p) + (0.05 + v * 0.09) * Math.sin(3 * p)) *
        (1 + sway * 0.09) +
      breath.band * (0.09 + 0.3 * Math.exp(-t * 22));
  }
  shape(out, 0.05, hold, 0.2);
  return level([out], 0.45 + v * 0.55);
};

// ── low ───────────────────────────────────────────────────────────────────────

/** A round low tone; `drive` makes it speak on small loudspeakers. */
const low =
  (o: {
    drive: number;
    saw: number;
    cut: number;
    open: number;
    life: number;
    slide?: number;
  }): Voice =>
  (note, hold, v) => {
    const hz = hertz(note);
    const out = buffer(Math.min(hold, o.life * 4) + 0.12);
    const f = new Filter();
    let p = 0;
    let q = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE;
      const now = hz * (1 + (o.slide ?? 0) * Math.exp(-t * 34));
      p += now / RATE;
      q += (now / RATE) * 1.003;
      if (p >= 1) p -= 1;
      if (q >= 1) q -= 1;
      if (i % 16 === 0) f.set(o.cut * (1 + o.open * Math.exp(-t * 9) * (0.4 + v)) + hz, 0.9);
      const x =
        Math.sin(TAU * p) * (1 - o.saw * 0.4) +
        (saw(p, now / RATE) + saw(q, now / RATE)) * o.saw * 0.5;
      out[i] = Math.tanh(f.run(x) * (1 + o.drive * 2)) * Math.exp(-t / o.life);
    }
    shape(out, 0.004, hold, 0.09);
    return level([out], 0.5 + v * 0.5);
  };

/** A double bass, plucked: the string with a lot of body. */
const doubleBass: Voice = (note, hold, v, r) => {
  const [body] = string({ soft: 0.86, life: 1.5, at: 0.22, body: 0.5 })(note, hold, v, r);
  const hz = hertz(note);
  const deep = new Float32Array(body.length);
  ring(deep, hz, 0.8, 0.75, 0.3);
  ring(deep, hz * 2, 0.34, 0.45, 0.8);
  const thumb = new Filter().set(700, 1.1);
  for (let i = 0; i < body.length; i++) {
    const tap = i < 1600 ? thumb.run(r() * 2 - 1) * 0.35 * Math.exp(-i / 260) : 0;
    deep[i] = (deep[i] as number) + (body[i] as number) * 0.6 + tap;
  }
  shape(deep, 0.004, hold, 0.12);
  return level([deep], 0.5 + v * 0.5);
};

// ── drums; the pitch is not used ──────────────────────────────────────────────

const kick =
  (o: {
    hz: number;
    from: number;
    bend: number;
    life: number;
    click: number;
    drive?: number;
  }): Voice =>
  (_n, _h, v, r) => {
    const out = buffer(o.life * 5);
    let p = 0;
    const beater = new Filter().set(2600, 0.8);
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE;
      p += (TAU * (o.hz + (o.from - o.hz) * Math.exp(-t * o.bend))) / RATE;
      const tap = i < 500 ? beater.run(r() * 2 - 1) * o.click * Math.exp(-i / 90) : 0;
      out[i] = Math.tanh(Math.sin(p) * Math.exp(-t / o.life) * (1.1 + (o.drive ?? 0) * 2) + tap);
    }
    shape(out, 0.0008, 99, 0.1);
    return level([out], 0.55 + v * 0.45);
  };
const snare =
  (o: { hz: number; tone: number; life: number; wires: number; colour: number }): Voice =>
  (_n, _h, v, r) => {
    const left = buffer(Math.max(o.life, o.wires) * 5.5);
    const right = new Float32Array(left.length);
    const f = [new Filter().set(o.colour, 0.6), new Filter().set(o.colour * 1.06, 0.6)];
    for (let i = 0; i < left.length; i++) {
      const t = i / RATE;
      const skin =
        (Math.sin(TAU * o.hz * t * (1 + 0.5 * Math.exp(-t * 60))) +
          0.6 * Math.sin(TAU * o.hz * 1.72 * t)) *
        o.tone *
        Math.exp(-t / o.life);
      const g = Math.exp(-t / (o.wires * (0.6 + v * 0.4)));
      f[0]?.run(r() * 2 - 1);
      f[1]?.run(r() * 2 - 1);
      left[i] = skin + ((f[0]?.high ?? 0) * 0.6 + (f[0]?.band ?? 0)) * g;
      right[i] = skin + ((f[1]?.high ?? 0) * 0.6 + (f[1]?.band ?? 0)) * g;
    }
    shape(left, 0.0006, 99, 0.1);
    shape(right, 0.0006, 99, 0.1);
    return level([left, right], 0.4 + v * 0.6);
  };
/** Metal or grains: noise above a height, with an edge that hisses or rings. */
const hiss =
  (o: { hz: number; life: number; attack?: number; ring?: number; q?: number }): Voice =>
  (_n, _h, v, r) => {
    const make = () => {
      const out = buffer((o.attack ?? 0) + o.life * 6);
      const f = new Filter().set(o.hz, o.q ?? 0.8);
      const again = new Filter().set(o.hz * 0.9, 0.7);
      const tones = [2.03, 2.71, 3.41, 4.17, 5.43].map((k) => ({ w: 1010 * k, p: r() }));
      const a = (o.attack ?? 0.0005) * RATE;
      for (let i = 0; i < out.length; i++) {
        let x = r() * 2 - 1;
        if (o.ring) {
          let m = 0;
          for (const tone of tones) {
            tone.p += tone.w / RATE;
            if (tone.p >= 1) tone.p -= 1;
            m += tone.p < 0.5 ? 1 : -1;
          }
          x = x * (1 - o.ring) + (m / 5) * o.ring * 1.6;
        }
        f.run(x);
        again.run(f.high);
        const g = i < a ? i / a : Math.exp(-(i - a) / RATE / o.life);
        out[i] = again.high * g;
      }
      return shape(out, 0.0004, 99, 0.1);
    };
    return level(o.life > 0.12 ? [make(), make()] : [make()], 0.3 + v * 0.7);
  };
/** Several hands, never quite together. */
const hands: Voice = (_n, _h, v, r) => {
  const make = () => {
    const out = buffer(0.5);
    const f = new Filter().set(1250, 1.1);
    const starts = [0, r.range(0.007, 0.011), r.range(0.017, 0.022), r.range(0.026, 0.031)];
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE;
      let g = 0;
      for (const [k, s] of starts.entries())
        if (t >= s) g = Math.max(g, Math.exp(-(t - s) / (k === 3 ? 0.075 : 0.005)));
      f.run(r() * 2 - 1);
      out[i] = (f.band + f.high * 0.22) * g;
    }
    return shape(out, 0.0004, 99, 0.1);
  };
  return level([make(), make()], 0.4 + v * 0.6);
};
/** A brush drawn over the skin. */
const brush: Voice = (_n, hold, v, r) => {
  const out = buffer(hold + 0.1);
  const f = new Filter().set(2700, 0.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE / Math.max(0.05, hold);
    f.run(r() * 2 - 1);
    out[i] = (f.band + f.high * 0.35) * Math.sin(Math.PI * Math.min(1, t)) ** 0.7;
  }
  shape(out, 0.01, hold, 0.08);
  return level([out], 0.3 + v * 0.7);
};
/** Air that gets brighter until something begins. */
const lift: Voice = (_n, hold, v, r) => {
  const make = () => {
    const out = buffer(hold);
    const f = new Filter();
    for (let i = 0; i < out.length; i++) {
      const k = i / out.length;
      if (i % 32 === 0) f.set(300 * 20 ** k, 1.6);
      f.run(r() * 2 - 1);
      out[i] = f.band * k * k;
    }
    for (let i = 0; i < 400 && i < out.length; i++)
      out[out.length - 1 - i] = ((out[out.length - 1 - i] as number) * i) / 400;
    return out;
  };
  return level([make(), make()], 0.4 + v * 0.6);
};
/** Dust and the hum of an old record. */
const dust: Voice = (_n, hold, _v, r) => {
  const make = () => {
    const out = buffer(hold);
    const f = new Filter().set(1700, 0.6);
    const pop = new Filter().set(2600, 1.8);
    for (let i = 0; i < out.length; i++) {
      const spark = r() < 7 / RATE ? r.range(-1, 1) * 24 * r() ** 2 : 0;
      f.run(r() * 2 - 1);
      pop.run(spark);
      out[i] = f.band * 0.12 + pop.band;
    }
    return shape(out, 0.4, Math.max(0, hold - 0.5), 0.5);
  };
  return level([make(), make()], 1);
};

export const VOICES = {
  felt: piano(0.55, 0.5),
  piano: piano(1.15, 0.16),
  tines,
  organ: pipes(
    [
      [1, 1],
      [2, 0.7],
      [3, 0.45],
      [4, 0.2],
    ],
    0.006,
    0.05,
    0.0014,
  ),
  chapel: pipes(
    [
      [0.5, 0.4],
      [1, 1],
      [2, 0.6],
      [3, 0.12],
      [4, 0.32],
      [6, 0.1],
      [8, 0.12],
    ],
    0.07,
    0.35,
  ),
  reeds: pipes(
    [
      [1, 1],
      [2, 0.85],
      [3, 0.7],
      [4, 0.5],
      [5, 0.42],
      [6, 0.28],
      [7, 0.2],
      [8, 0.12],
    ],
    0.035,
    0.07,
    0.0022,
  ),
  guitar: string({ soft: 0.42, life: 1.9, at: 0.17, body: 0.55 }),
  nylon: string({ soft: 0.74, life: 1.35, at: 0.26, body: 0.7 }),
  pizzicato: string({ soft: 0.8, life: 0.3, at: 0.2, body: 0.9 }),
  marimba: struck(
    [
      [1, 1, 0.42],
      [3.93, 0.24, 0.09],
      [9.2, 0.07, 0.035],
    ],
    0.22,
  ),
  thumb: struck(
    [
      [1, 1, 0.55],
      [5.4, 0.16, 0.12],
      [6.3, 0.09, 0.05],
    ],
    0.4,
  ),
  musicBox: struck(
    [
      [1, 1, 0.9],
      [2, 0.16, 0.6],
      [6.27, 0.2, 0.18],
      [11.1, 0.06, 0.06],
    ],
    0.3,
  ),
  glass: struck(
    [
      [1, 1, 1.5],
      [2.76, 0.34, 0.9],
      [5.4, 0.16, 0.45],
      [8.93, 0.07, 0.2],
    ],
    0.04,
    30,
  ),
  strings: wide({
    voices: 5,
    cents: 9,
    attack: 0.32,
    release: 0.6,
    dark: 700,
    light: 3400,
    open: 0.7,
    vibrato: 0.0032,
    air: 0.03,
  }),
  bows: wide({
    voices: 4,
    cents: 7,
    attack: 0.025,
    release: 0.12,
    dark: 900,
    light: 3600,
    open: 0.05,
    vibrato: 0.0018,
    air: 0.08,
  }),
  brass: wide({
    voices: 3,
    cents: 6,
    attack: 0.09,
    release: 0.28,
    dark: 260,
    light: 2300,
    open: 0.22,
    vibrato: 0.0016,
  }),
  pad: wide({
    voices: 4,
    cents: 12,
    attack: 0.9,
    release: 1.6,
    dark: 260,
    light: 1500,
    open: 2.4,
  }),
  choir: wide({
    voices: 5,
    cents: 11,
    attack: 0.5,
    release: 0.9,
    dark: 1800,
    light: 3200,
    open: 0.6,
    vibrato: 0.004,
    air: 0.05,
    vowel: [620, 1080],
  }),
  wire: wide({
    voices: 2,
    cents: 7,
    attack: 0.004,
    release: 0.12,
    dark: 3800,
    light: 900,
    open: 0.11,
    q: 1.8,
  }),
  lead: wide({
    voices: 3,
    cents: 9,
    attack: 0.02,
    release: 0.22,
    dark: 1500,
    light: 3800,
    open: 0.2,
    q: 1.1,
    vibrato: 0.0035,
  }),
  stab: wide({
    voices: 4,
    cents: 14,
    attack: 0.003,
    release: 0.1,
    dark: 4200,
    light: 700,
    open: 0.13,
    q: 1.3,
  }),
  flute,
  bass: low({ drive: 0.35, saw: 0.12, cut: 420, open: 1.5, life: 2.4 }),
  sawBass: low({ drive: 0.5, saw: 0.85, cut: 330, open: 3.2, life: 1.6 }),
  weight: low({ drive: 0.7, saw: 0, cut: 900, open: 0.5, life: 1.5, slide: 0.55 }),
  doubleBass,
  kick: kick({ hz: 48, from: 190, bend: 38, life: 0.17, click: 0.5 }),
  softKick: kick({ hz: 52, from: 120, bend: 30, life: 0.13, click: 0.12 }),
  deepKick: kick({ hz: 41, from: 160, bend: 26, life: 0.32, click: 0.35, drive: 0.5 }),
  tom: kick({ hz: 74, from: 150, bend: 14, life: 0.36, click: 0.25 }),
  lowTom: kick({ hz: 54, from: 110, bend: 11, life: 0.5, click: 0.3 }),
  snare: snare({ hz: 186, tone: 0.7, life: 0.07, wires: 0.11, colour: 2100 }),
  dustySnare: snare({ hz: 172, tone: 0.9, life: 0.06, wires: 0.075, colour: 1300 }),
  bigSnare: snare({ hz: 164, tone: 0.8, life: 0.12, wires: 0.24, colour: 1700 }),
  rim: struck(
    [
      [1, 1, 0.02],
      [2.7, 0.8, 0.012],
    ],
    0.6,
  ),
  hat: hiss({ hz: 7600, life: 0.03, ring: 0.45 }),
  openHat: hiss({ hz: 7000, life: 0.16, ring: 0.45 }),
  ride: hiss({ hz: 5600, life: 0.34, ring: 0.7 }),
  crash: hiss({ hz: 3600, life: 0.75, ring: 0.3 }),
  shaker: hiss({ hz: 5400, life: 0.035, attack: 0.03, q: 1.2 }),
  tick: hiss({ hz: 3900, life: 0.008, q: 3 }),
  hands,
  brush,
  lift,
  dust,
} satisfies Record<string, Voice>;
export type VoiceName = keyof typeof VOICES;

/** Notes that were made once and are used again. */
export class Bench {
  private made = new Map<string, Sample>();
  note(name: VoiceName, note: number, hold: number, v: number): Sample {
    // Strength in eight steps and length in sixteenths of a second: the ear hears no difference.
    const force = Math.max(1, Math.min(8, Math.round(v * 8))) / 8;
    const long = Math.max(0.03, Math.round(hold * 32) / 32);
    const key = `${name} ${note} ${force} ${long}`;
    let s = this.made.get(key);
    if (!s) {
      let seed = 7;
      for (let i = 0; i < key.length; i++) seed = (Math.imul(seed, 31) + key.charCodeAt(i)) | 0;
      s = VOICES[name](note, long, force, random(seed));
      this.made.set(key, s);
    }
    return s;
  }
}
