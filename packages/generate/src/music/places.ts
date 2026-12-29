/**
 * The sound of places, calculated: wind and water are noise through moving filters, everything that
 * happens in them is made one at a time. A loop goes on where it began without a seam.
 */
import { type Random, random } from "../random.ts";
import { header, Room } from "./mix.ts";
import { Filter, RATE } from "./voices.ts";

/** Noise that never stands still. */
interface Bed {
  pass: "low" | "band" | "high";
  hz: number;
  q?: number;
  gain: number;
  /** How far loudness and colour wander, 0..1, and how many seconds one wave of it lasts. */
  sway: number;
  each: number;
}
interface Happening {
  /** Seconds from one to the next on average, or exactly when `steady`. */
  each: number;
  steady?: boolean;
  gain: [number, number];
  /** How much of it is heard from the walls. */
  room?: number;
  /** Mostly in the middle (0) or anywhere (1). */
  wide?: number;
  make(r: Random): Float32Array;
}
export interface Place {
  id: string;
  name: string;
  words: string;
  beds: Bed[];
  happens: Happening[];
  /** Size and dullness of the room. */
  room?: [number, number];
  /** People talking, too far away to be understood. */
  voices?: number;
  hum?: [number, number][];
}

const TAU = Math.PI * 2;
const between = (r: Random, a: number, b: number) => a + (b - a) * r();
const take = (seconds: number) => new Float32Array(Math.ceil(seconds * RATE));
type Path = (t: number, k: number) => number;

/** One tone whose pitch and strength follow a path; `k` runs from 0 to 1. */
function tone(seconds: number, hz: Path, gain: Path, over = 0): Float32Array {
  const out = take(seconds);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const k = i / out.length;
    phase += hz(t, k) / RATE;
    const v = Math.sin(TAU * phase) + over * Math.sin(2 * TAU * phase);
    out[i] = v * gain(t, k);
  }
  return out;
}
function hiss(seconds: number, r: Random, hz: Path, q: number, gain: Path): Float32Array {
  const out = take(seconds);
  const f = new Filter();
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const k = i / out.length;
    if (i % 32 === 0) f.set(hz(t, k), q);
    f.run(r() * 2 - 1);
    out[i] = f.band * gain(t, k);
  }
  return out;
}
const join = (parts: [number, Float32Array][]): Float32Array => {
  const out = take(Math.max(...parts.map(([at, p]) => at + p.length / RATE)));
  for (const [at, p] of parts) {
    const from = Math.round(at * RATE);
    for (let i = 0; i < p.length && from + i < out.length; i++)
      out[from + i] = (out[from + i] as number) + (p[i] as number);
  }
  return out;
};
const hump: Path = (_, k) => Math.sin(Math.PI * k) ** 2;
/** Partials that ring and die: glass, metal, wood. */
const struck = (r: Random, hz: number, ratios: number[], life: number) =>
  join(
    ratios.map((p, i): [number, Float32Array] => [
      0,
      tone(
        life * 5,
        () => hz * p,
        (t) => (Math.exp((-t * (1 + i * 0.8)) / life) * Math.min(1, t * 900)) / (i + 1.2),
        0,
      ),
    ]),
  ).map((v, i) => v + (i < 90 ? (r() - 0.5) * 0.2 * (1 - i / 90) : 0));

const drop = (r: Random) => {
  const hz = between(r, 900, 3200);
  return tone(
    0.06,
    (t) => hz * (1 + t * 9),
    (t) => Math.exp(-t * 110) * Math.min(1, t * 1500),
  );
};
/** Rain on something near: short dull taps, not tones. */
const tap = (r: Random) => {
  const hz = between(r, 700, 2600);
  return hiss(
    0.03,
    r,
    () => hz,
    3,
    (t) => Math.exp(-t * 260) * 3,
  );
};
const bubble = (r: Random) => {
  const hz = between(r, 260, 900);
  const up = between(r, 1.4, 2.6);
  return tone(
    between(r, 0.05, 0.14),
    (_, k) => hz * (1 + (up - 1) * k * k),
    (t, k) => Math.min(1, t * 400) * (1 - k) ** 1.5,
  );
};
const crackle = (r: Random) => {
  const loud = r() ** 3;
  const hz = between(r, 900, 5200);
  return hiss(
    0.02 + loud * 0.05,
    r,
    () => hz,
    1.4,
    (t) => Math.exp(-t * (loud > 0.5 ? 130 : 420)) * (0.5 + loud * 4),
  );
};
/** A blackbird thinks of a few notes, then answers itself. */
const song = (r: Random) => {
  const parts: [number, Float32Array][] = [];
  const home = between(r, 1900, 2600);
  let at = 0;
  for (let i = 0, n = 3 + Math.floor(r() * 4); i < n; i++) {
    const a = home * between(r, 0.82, 1.45);
    const b = a * between(r, 0.8, 1.2);
    const long = between(r, 0.08, 0.26);
    const shake = r() < 0.3 ? between(r, 18, 30) : 0;
    parts.push([
      at,
      tone(
        long,
        (t, k) => a + (b - a) * k + (shake ? Math.sin(TAU * shake * t) * a * 0.05 : 0),
        hump,
        0.08,
      ),
    ]);
    at += long + between(r, 0.02, 0.09);
  }
  return join(parts);
};
/** Small birds repeat one word quickly. */
const chirps = (r: Random) => {
  const hz = between(r, 3600, 5600);
  const fall = between(r, 0.72, 1.25);
  const each = between(r, 0.09, 0.17);
  return join(
    Array.from({ length: 2 + Math.floor(r() * 6) }, (_, i): [number, Float32Array] => [
      i * each,
      tone(each * 0.55, (_t, k) => hz * (1 + (fall - 1) * k), hump),
    ]),
  );
};
const cricket = (r: Random) => {
  const hz = between(r, 4100, 4900);
  return join(
    Array.from({ length: 3 }, (_, i): [number, Float32Array] => [
      i * 0.034,
      tone(0.024, () => hz, hump, 0.15),
    ]),
  );
};
const owl = (r: Random) => {
  const hz = between(r, 330, 390);
  const hoo = (long: number) =>
    tone(
      long,
      (t, k) => hz * (1 + 0.04 * Math.sin(Math.PI * k)) + Math.sin(TAU * 11 * t) * 4,
      hump,
      0.12,
    );
  return join([
    [0, hoo(0.55)],
    [1.5, hoo(0.12)],
    [1.72, hoo(0.14)],
    [2.0, hoo(0.95)],
  ]);
};
const gull = (r: Random) => {
  const hz = between(r, 900, 1250);
  return join(
    Array.from({ length: 2 + Math.floor(r() * 4) }, (_, i): [number, Float32Array] => [
      i * 0.42,
      tone(
        0.34,
        (t, k) => hz * (1.0 + 0.55 * Math.sin(Math.PI * k ** 0.6)) + Math.sin(TAU * 34 * t) * 30,
        (t, k) => hump(t, k) * (1 - i * 0.14),
        0.5,
      ),
    ]),
  );
};
/** Comes, passes and is gone; the pitch falls on the way. */
const car = (r: Random) => {
  const long = between(r, 5, 8);
  const hz = between(r, 380, 720);
  return hiss(
    long,
    r,
    (_, k) => hz * (1.25 - 0.5 / (1 + Math.exp(-(k - 0.5) * 14))),
    0.7,
    (_, k) => Math.exp(-(((k - 0.5) * 5) ** 2)) * 1.6,
  );
};
const cup = (r: Random) => struck(r, between(r, 1900, 3400), [1, 2.32, 3.9, 5.1], 0.05);
const rope = (r: Random) => struck(r, between(r, 620, 980), [1, 2.1, 3.6, 5.4], 0.12);
const cavern = (r: Random) => {
  const hz = between(r, 700, 1700);
  return tone(
    0.16,
    (t) => hz * (1 + 2.2 * t),
    (t) => Math.exp(-t * 34) * Math.min(1, t * 900),
  );
};
/** Two axles, a joint in the rail, two axles. */
const joint = (r: Random) => {
  const knock = (v: number) =>
    hiss(
      0.16,
      r,
      (t) => 150 + 500 * Math.exp(-t * 60),
      1.6,
      (t) => Math.exp(-t * 34) * v,
    );
  return join([
    [0, knock(2.4)],
    [0.13, knock(1.8)],
    [0.52, knock(1.5)],
    [0.65, knock(1.1)],
  ]);
};
const wave = (r: Random) => {
  const long = between(r, 5, 7.5);
  return hiss(
    long,
    r,
    (_, k) => 380 + 1500 * Math.sin(Math.PI * k ** 0.55) ** 2,
    0.5,
    (_, k) => (k < 0.3 ? (k / 0.3) ** 2.2 : ((1 - k) / 0.7) ** 1.7) * 1.8,
  );
};
const gust = (r: Random) => {
  const hz = between(r, 340, 620);
  const up = between(r, 1.2, 1.7);
  return hiss(
    between(r, 3.5, 7),
    r,
    (_, k) => hz * (1 + (up - 1) * Math.sin(Math.PI * k)),
    between(r, 4, 9),
    (t, k) => hump(t, k) * 1.1,
  );
};
const key = (r: Random) => {
  const hz = between(r, 1300, 2600);
  return hiss(
    0.035,
    r,
    () => hz,
    1.5,
    (t) => Math.exp(-t * 190) * 2.4,
  );
};
const typing = (r: Random) => {
  let at = 0;
  return join(
    Array.from({ length: 4 + Math.floor(r() * 12) }, (): [number, Float32Array] => {
      at += between(r, 0.07, 0.22);
      return [at, key(r)];
    }),
  );
};
const steps = (r: Random) =>
  join(
    Array.from({ length: 5 + Math.floor(r() * 4) }, (_, i): [number, Float32Array] => [
      i * 0.56,
      hiss(
        0.12,
        r,
        (t) => 1100 * Math.exp(-t * 20) + 180,
        1,
        (t) => Math.exp(-t * 42) * (0.5 + 0.12 * i),
      ),
    ]),
  );

export const PLACES: readonly Place[] = [
  {
    id: "rain-window",
    name: "Rain on the window",
    words: "weather indoors calm sleep",
    beds: [
      { pass: "band", hz: 1500, q: 0.5, gain: 0.09, sway: 0.25, each: 7 },
      { pass: "low", hz: 240, gain: 0.2, sway: 0.3, each: 9 },
    ],
    happens: [{ each: 0.03, gain: [0.03, 0.2], wide: 1, room: 0.15, make: tap }],
    room: [0.2, 0.7],
  },
  {
    id: "downpour",
    name: "Downpour",
    words: "heavy rain storm street weather",
    beds: [
      { pass: "band", hz: 2600, q: 0.4, gain: 0.32, sway: 0.2, each: 4 },
      { pass: "low", hz: 400, gain: 0.3, sway: 0.3, each: 6 },
    ],
    happens: [{ each: 0.012, gain: [0.03, 0.13], wide: 1, make: drop }],
  },
  {
    id: "shingle",
    name: "Waves on shingle",
    words: "sea ocean beach coast water",
    beds: [{ pass: "low", hz: 330, gain: 0.26, sway: 0.4, each: 8 }],
    happens: [
      { each: 5.2, gain: [0.35, 0.6], wide: 0.5, make: wave },
      { each: 17, gain: [0.02, 0.05], wide: 1, room: 0.5, make: gull },
    ],
    room: [0.5, 0.6],
  },
  {
    id: "harbour",
    name: "Harbour at noon",
    words: "boats gulls ropes masts sea port",
    beds: [
      { pass: "low", hz: 420, gain: 0.16, sway: 0.5, each: 5 },
      { pass: "band", hz: 700, q: 0.6, gain: 0.06, sway: 0.8, each: 3 },
    ],
    happens: [
      { each: 0.75, gain: [0.02, 0.08], wide: 1, room: 0.3, make: rope },
      { each: 6, gain: [0.03, 0.09], wide: 1, room: 0.5, make: gull },
      { each: 0.4, gain: [0.04, 0.13], wide: 0.8, make: bubble },
    ],
    room: [0.55, 0.5],
  },
  {
    id: "brook",
    name: "Brook",
    words: "stream water forest calm river",
    beds: [
      { pass: "band", hz: 1100, q: 0.6, gain: 0.15, sway: 0.3, each: 2.5 },
      { pass: "band", hz: 420, q: 0.8, gain: 0.12, sway: 0.4, each: 3.5 },
    ],
    happens: [{ each: 0.028, gain: [0.03, 0.17], wide: 0.9, make: bubble }],
  },
  {
    id: "first-birds",
    name: "First birds",
    words: "morning forest dawn garden spring nature",
    beds: [
      { pass: "band", hz: 900, q: 0.4, gain: 0.035, sway: 0.6, each: 6 },
      { pass: "low", hz: 200, gain: 0.1, sway: 0.4, each: 9 },
    ],
    happens: [
      { each: 3.2, gain: [0.05, 0.16], wide: 1, room: 0.7, make: song },
      { each: 2.1, gain: [0.015, 0.06], wide: 1, room: 0.8, make: chirps },
    ],
    room: [0.8, 0.45],
  },
  {
    id: "summer-night",
    name: "Summer night",
    words: "crickets owl field dark evening nature",
    beds: [
      { pass: "low", hz: 260, gain: 0.09, sway: 0.4, each: 8 },
      { pass: "band", hz: 5200, q: 3, gain: 0.03, sway: 0.3, each: 5 },
    ],
    happens: [
      { each: 0.6, steady: true, gain: [0.03, 0.05], wide: 0.3, make: cricket },
      { each: 0.31, gain: [0.008, 0.024], wide: 1, room: 0.4, make: cricket },
      { each: 14, gain: [0.05, 0.09], wide: 1, room: 1, make: owl },
    ],
    room: [0.85, 0.6],
  },
  {
    id: "ridge",
    name: "Wind on the ridge",
    words: "mountain storm cold weather air",
    beds: [
      { pass: "low", hz: 360, gain: 0.34, sway: 0.8, each: 4 },
      { pass: "band", hz: 800, q: 0.8, gain: 0.07, sway: 0.9, each: 3 },
    ],
    happens: [{ each: 2.6, gain: [0.1, 0.3], wide: 1, make: gust }],
  },
  {
    id: "stove",
    name: "Wood stove",
    words: "fire fireplace warm winter cabin crackle",
    beds: [
      { pass: "low", hz: 170, gain: 0.34, sway: 0.5, each: 1.8 },
      { pass: "band", hz: 520, q: 0.6, gain: 0.05, sway: 0.7, each: 1.2 },
    ],
    happens: [
      { each: 0.09, gain: [0.04, 0.3], wide: 0.5, room: 0.12, make: crackle },
      { each: 7, gain: [0.05, 0.1], wide: 0.4, room: 0.2, make: gust },
    ],
    room: [0.25, 0.7],
  },
  {
    id: "corner-cafe",
    name: "Corner café",
    words: "coffee people talk restaurant bar voices",
    beds: [
      { pass: "low", hz: 300, gain: 0.08, sway: 0.2, each: 6 },
      { pass: "band", hz: 1800, q: 0.4, gain: 0.012, sway: 0.4, each: 8 },
    ],
    voices: 7,
    happens: [
      { each: 1.7, gain: [0.02, 0.09], wide: 1, room: 0.5, make: cup },
      { each: 9, gain: [0.04, 0.09], wide: 0.8, room: 0.4, make: steps },
    ],
    room: [0.42, 0.55],
  },
  {
    id: "night-train",
    name: "Night train",
    words: "rail journey travel compartment wheels",
    beds: [
      { pass: "low", hz: 210, gain: 0.5, sway: 0.25, each: 3 },
      { pass: "band", hz: 620, q: 0.7, gain: 0.05, sway: 0.4, each: 4 },
    ],
    hum: [
      [98, 0.012],
      [147, 0.006],
    ],
    happens: [{ each: 1.5, steady: true, gain: [0.16, 0.2], wide: 0.15, room: 0.25, make: joint }],
    room: [0.18, 0.8],
  },
  {
    id: "wet-street",
    name: "Wet street",
    words: "city traffic cars town evening",
    beds: [
      { pass: "low", hz: 190, gain: 0.34, sway: 0.3, each: 9 },
      { pass: "band", hz: 1000, q: 0.4, gain: 0.03, sway: 0.4, each: 6 },
    ],
    happens: [
      { each: 3.4, gain: [0.1, 0.36], wide: 1, make: car },
      { each: 12, gain: [0.03, 0.07], wide: 1, room: 0.4, make: steps },
    ],
    room: [0.5, 0.6],
  },
  {
    id: "quiet-office",
    name: "Quiet office",
    words: "work computer keyboard typing room studio",
    beds: [
      { pass: "low", hz: 260, gain: 0.15, sway: 0.08, each: 9 },
      { pass: "band", hz: 1300, q: 0.4, gain: 0.014, sway: 0.1, each: 9 },
    ],
    hum: [[100, 0.004]],
    happens: [
      { each: 2.8, gain: [0.03, 0.12], wide: 0.9, room: 0.3, make: typing },
      { each: 13, gain: [0.02, 0.05], wide: 1, room: 0.5, make: steps },
      { each: 11, gain: [0.015, 0.03], wide: 1, room: 0.5, make: cup },
    ],
    room: [0.35, 0.6],
  },
  {
    id: "cave",
    name: "Dripping cave",
    words: "underground water drops dark echo",
    beds: [{ pass: "low", hz: 130, gain: 0.3, sway: 0.3, each: 10 }],
    happens: [
      { each: 1.1, gain: [0.05, 0.22], wide: 1, room: 1.4, make: cavern },
      { each: 0.7, gain: [0.01, 0.05], wide: 1, room: 1.6, make: drop },
    ],
    room: [1, 0.3],
  },
  {
    id: "under-water",
    name: "Under water",
    words: "dive sea deep bubbles",
    beds: [
      { pass: "low", hz: 150, gain: 0.7, sway: 0.5, each: 4 },
      { pass: "band", hz: 340, q: 2, gain: 0.05, sway: 0.8, each: 3 },
    ],
    happens: [{ each: 0.16, gain: [0.02, 0.14], wide: 0.9, room: 0.5, make: bubble }],
    room: [0.7, 0.95],
  },
];
export const place = (id: string) => PLACES.find((p) => p.id === id);

export interface PlaceRequest {
  place: string;
  seconds: number;
  seed: number;
  /** Ends where it begins, so that it can be repeated. */
  loop?: boolean;
}
export const placeRequest = (raw: Partial<PlaceRequest>): PlaceRequest => {
  const within = (v: unknown, min: number, max: number, or: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or;
  return {
    place: place(String(raw.place))?.id ?? (PLACES[0] as Place).id,
    seconds: within(raw.seconds, 2, 600, 24),
    seed: Math.floor(within(raw.seed, 0, 0xffffffff, 1)),
    loop: raw.loop === true,
  };
};

/** Runs smoothly from one random height to the next. */
class Drift {
  private a: number;
  private b: number;
  private k = 0;
  private r: Random;
  private step: number;
  constructor(r: Random, each: number, block: number) {
    this.r = r;
    this.a = r() * 2 - 1;
    this.b = r() * 2 - 1;
    this.step = block / RATE / each;
  }
  next() {
    this.k += this.step * (0.6 + 0.8 * Math.abs(this.b));
    if (this.k >= 1) {
      this.k %= 1;
      this.a = this.b;
      this.b = this.r() * 2 - 1;
    }
    const s = this.k * this.k * (3 - 2 * this.k);
    return this.a + (this.b - this.a) * s;
  }
}

/** Mouths far away: a buzzing pitch and two hollows that change with every syllable. */
function babble(out: [Float32Array, Float32Array], r: Random, gain: number) {
  const n = out[0].length;
  const high = r() < 0.5 ? between(r, 95, 135) : between(r, 165, 225);
  const pan = between(r, 0.15, 0.85);
  const [one, two] = [new Filter(), new Filter()];
  let phase = 0;
  let i = Math.floor(between(r, 0, 2) * RATE);
  while (i < n) {
    // A sentence, then the other person's turn.
    const words = 5 + Math.floor(r() * 14);
    for (let w = 0; w < words && i < n; w++) {
      const long = Math.floor(between(r, 0.09, 0.24) * RATE);
      one.set(between(r, 320, 780), 5);
      two.set(between(r, 950, 2100), 6);
      const hz = high * between(r, 0.9, 1.22) * (1.1 - (0.2 * w) / words);
      const v = gain * between(r, 0.5, 1);
      for (let k = 0; k < long && i < n; k++, i++) {
        phase = (phase + hz / RATE) % 1;
        const source = 1 - 2 * phase + (r() - 0.5) * 0.25;
        one.run(source);
        two.run(source);
        const s = (one.band + two.band * 0.45) * v * Math.sin((Math.PI * k) / long);
        out[0][i] = (out[0][i] as number) + s * (1 - pan);
        out[1][i] = (out[1][i] as number) + s * pan;
      }
      if (r() < 0.25) i += Math.floor(between(r, 0.04, 0.16) * RATE);
    }
    i += Math.floor(between(r, 0.6, 3.5) * RATE);
  }
}

/** Yields the share that is done; returns a WAV file of exactly `seconds`. */
export function* playPlace(raw: Partial<PlaceRequest>): Generator<number, Uint8Array<ArrayBuffer>> {
  const request = placeRequest(raw);
  const what = place(request.place) as Place;
  const frames = Math.round(request.seconds * RATE);
  // What comes after the end of a loop is laid over its beginning.
  const over = request.loop ? Math.min(Math.round(RATE * 1.5), frames >> 1) : 0;
  const all = frames + over;
  const out: [Float32Array, Float32Array] = [new Float32Array(all), new Float32Array(all)];
  const wet: [Float32Array, Float32Array] = [new Float32Array(all), new Float32Array(all)];
  const steps = what.beds.length + what.happens.length + 3;
  let done = 0;
  const seed = random((request.seed ^ 0x51f15e) >>> 0);
  const seedOf = () => random(Math.floor(seed() * 0xffffffff));

  for (const bed of what.beds) {
    for (const channel of out) {
      const r = seedOf();
      const noise = seedOf();
      const f = new Filter();
      const loud = new Drift(r, bed.each, 256);
      const colour = new Drift(r, bed.each * 1.3, 256);
      let g = 0;
      let to = 0;
      for (let i = 0; i < all; i++) {
        if (i % 256 === 0) {
          to = bed.gain * (1 + loud.next() * bed.sway * 0.8);
          if (i === 0) g = to;
          f.set(bed.hz * 2 ** (colour.next() * bed.sway * 0.6), bed.q ?? 0.6);
        }
        g += (to - g) * 0.004;
        f.run(noise() * 2 - 1);
        channel[i] = (channel[i] as number) + f[bed.pass] * g;
      }
    }
    yield ++done / steps;
  }
  for (const h of what.happens) {
    const r = seedOf();
    const wide = h.wide ?? 0.5;
    let t = h.steady ? h.each * 0.5 : -Math.log(1 - r()) * h.each * 0.4;
    while (t * RATE < all) {
      const made = h.make(r);
      const gain = between(r, h.gain[0], h.gain[1]);
      const pan = 0.5 + (r() - 0.5) * wide;
      const [l, rr] = [Math.cos((pan * Math.PI) / 2) * gain, Math.sin((pan * Math.PI) / 2) * gain];
      const from = Math.round(t * RATE);
      const send = h.room ?? 0;
      for (let i = 0; i < made.length && from + i < all; i++) {
        const v = made[i] as number;
        const at = from + i;
        out[0][at] = (out[0][at] as number) + v * l;
        out[1][at] = (out[1][at] as number) + v * rr;
        wet[0][at] = (wet[0][at] as number) + v * l * send;
        wet[1][at] = (wet[1][at] as number) + v * rr * send;
      }
      t += h.steady ? h.each : Math.max(0.004, -Math.log(1 - r()) * h.each);
    }
    yield ++done / steps;
  }
  for (let i = 0; i < (what.voices ?? 0); i++) {
    const own: [Float32Array, Float32Array] = [new Float32Array(all), new Float32Array(all)];
    babble(own, seedOf(), 0.05 + 0.02 * (i % 3));
    for (const c of [0, 1] as const)
      for (let k = 0; k < all; k++) {
        out[c][k] = (out[c][k] as number) + (own[c][k] as number) * 0.6;
        wet[c][k] = (wet[c][k] as number) + (own[c][k] as number) * 0.7;
      }
    yield done / steps;
  }
  for (const [hz, gain] of what.hum ?? [])
    for (let i = 0; i < all; i++) {
      const v = Math.sin((TAU * hz * i) / RATE) * gain;
      out[0][i] = (out[0][i] as number) + v;
      out[1][i] = (out[1][i] as number) + v;
    }
  yield ++done / steps;
  if (what.room) new Room(...what.room).run(wet[0], wet[1], out[0], out[1], all);
  yield ++done / steps;

  for (const channel of out) {
    for (let i = 0; i < over; i++) {
      const k = (Math.PI / 2) * (i / over);
      channel[i] =
        (channel[i] as number) * Math.sin(k) + (channel[frames + i] as number) * Math.cos(k);
    }
  }
  let peak = 1e-6;
  let power = 0;
  for (const channel of out)
    for (let i = 0; i < frames; i++) {
      const v = Math.abs(channel[i] as number);
      power += v * v;
      if (v > peak) peak = v;
    }
  // All places are about equally loud, however different their loudest moments are.
  const mean = Math.sqrt(power / (frames * 2));
  const gain = Math.min(0.085 / mean, 2.4 / peak);
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  header(view, frames);
  const fade = request.loop ? 0 : Math.min(frames / 3, RATE * 1.2);
  for (let i = 0; i < frames; i++) {
    const edge = fade ? Math.min(1, i / fade, (frames - 1 - i) / fade) : 1;
    const g = gain * Math.sin((Math.PI / 2) * edge);
    for (const c of [0, 1] as const) {
      const v = (out[c][i] as number) * g;
      // Round shoulders above six tenths instead of a hard edge.
      const a = Math.abs(v);
      const soft = a <= 0.6 ? v : Math.sign(v) * (0.6 + 0.29 * Math.tanh((a - 0.6) / 0.29));
      view.setInt16(44 + c * 2 + i * 4, Math.round(soft * 32767), true);
    }
  }
  yield 1;
  return bytes;
}
