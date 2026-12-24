/** Short sounds made by arithmetic: no recordings, nothing to download. */
import { random } from "../random.ts";

export const SAMPLE_RATE = 44100;
export const SOUND_GROUPS = [
  "Clicks",
  "Interface",
  "Chimes",
  "Whooshes",
  "Risers",
  "Impacts",
  "Ambiences",
] as const;
export type SoundGroup = (typeof SOUND_GROUPS)[number];

export interface StockSound {
  id: string;
  name: string;
  group: SoundGroup;
  seconds: number;
  /** Two channels of equal length, within -1..1. */
  render(): [Float32Array, Float32Array];
}

type Voice = (t: number, k: number) => [number, number];

function sound(group: SoundGroup, name: string, seconds: number, make: () => Voice): StockSound {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name,
    group,
    seconds,
    render() {
      const length = Math.round(seconds * SAMPLE_RATE);
      const left = new Float32Array(length);
      const right = new Float32Array(length);
      const voice = make();
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const [l, r] = voice(i / SAMPLE_RATE, i / length);
        left[i] = l;
        right[i] = r;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
      }
      // One loudness for all, and no click at either end.
      const gain = peak > 0 ? (group === "Ambiences" ? 0.5 : 0.85) / peak : 0;
      const fade = Math.min(length / 2, SAMPLE_RATE * (group === "Ambiences" ? 0.4 : 0.002));
      for (let i = 0; i < length; i++) {
        const edge = Math.min(1, i / fade, (length - 1 - i) / fade);
        left[i] = left[i]! * gain * edge;
        right[i] = right[i]! * gain * edge;
      }
      return [left, right];
    },
  };
}

const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
const white = (seed: number) => {
  const r = random(seed);
  return () => r() * 2 - 1;
};
/** A resonant band-pass whose frequency may change every sample. */
function band(q: number) {
  let low = 0;
  let mid = 0;
  return (input: number, hz: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(hz, SAMPLE_RATE / 7)) / SAMPLE_RATE);
    low += f * mid;
    mid += f * (input - low - mid / q);
    return mid;
  };
}
const mono = (v: number): [number, number] => [v, v];

const click = (name: string, hz: number, decay: number, noise: number, seed: number) =>
  sound("Clicks", name, 0.09, () => {
    const hiss = white(seed);
    return (t) => mono((sine(hz, t) * (1 - noise) + hiss() * noise) * Math.exp(-t * decay));
  });

const beeps = (name: string, notes: number[], each: number, decay: number, square = false) =>
  sound("Interface", name, notes.length * each + 0.12, () => (t) => {
    const i = Math.min(notes.length - 1, Math.floor(t / each));
    const local = t - i * each;
    const wave = square ? Math.tanh(sine(notes[i]!, local) * 4) * 0.6 : sine(notes[i]!, local);
    return mono(wave * Math.exp(-local * decay) * Math.min(1, local * 300));
  });

/** Bell tones: partials that are not whole multiples, each dying at its own speed. */
const chime = (
  name: string,
  notes: number[],
  gap: number,
  seconds: number,
  partials = [1, 2.76, 5.4],
) =>
  sound("Chimes", name, seconds, () => (t) => {
    let l = 0;
    let r = 0;
    for (const [i, hz] of notes.entries()) {
      const local = t - i * gap;
      if (local < 0) continue;
      let v = 0;
      for (const [k, p] of partials.entries())
        v += (sine(hz * p, local) * Math.exp(-local * (3 + k * 3))) / (k + 1) ** 1.4;
      const pan = notes.length > 1 ? i / (notes.length - 1) : 0.5;
      l += v * (1 - pan * 0.6);
      r += v * (0.4 + pan * 0.6);
    }
    return [l, r];
  });

const whoosh = (
  name: string,
  seconds: number,
  from: number,
  to: number,
  q: number,
  pan: number,
  seed: number,
) =>
  sound("Whooshes", name, seconds, () => {
    const hiss = white(seed);
    const filter = band(q);
    return (_, k) => {
      const v = filter(hiss(), from * (to / from) ** k) * Math.sin(Math.PI * k) ** 2;
      const at = 0.5 + pan * (k - 0.5);
      return [v * Math.cos((at * Math.PI) / 2), v * Math.sin((at * Math.PI) / 2)];
    };
  });

const riser = (
  name: string,
  seconds: number,
  from: number,
  to: number,
  noise: number,
  seed: number,
) =>
  sound("Risers", name, seconds, () => {
    const hiss = white(seed);
    const filter = band(3);
    let phase = 0;
    let other = 0;
    return (_, k) => {
      const hz = from * (to / from) ** k;
      phase += hz / SAMPLE_RATE;
      other += (hz * 1.008) / SAMPLE_RATE;
      const air = filter(hiss(), hz * 3) * noise;
      const env = k ** 1.6;
      return [
        (Math.sin(2 * Math.PI * phase) * (1 - noise) + air) * env,
        (Math.sin(2 * Math.PI * other) * (1 - noise) + air) * env,
      ];
    };
  });

const impact = (
  name: string,
  seconds: number,
  hz: number,
  noise: number,
  decay: number,
  seed: number,
) =>
  sound("Impacts", name, seconds, () => {
    const hiss = white(seed);
    const filter = band(0.8);
    let phase = 0;
    return (t) => {
      // The pitch falls as the blow rings out.
      phase += (hz * (1 + 2.5 * Math.exp(-t * 25))) / SAMPLE_RATE;
      return mono(
        Math.sin(2 * Math.PI * phase) * Math.exp(-t * decay) +
          filter(hiss(), 1800) * noise * Math.exp(-t * decay * 3),
      );
    };
  });

interface Air {
  hz: number;
  q: number;
  swell: number;
  /** Bursts a second, such as drops or crackles. */
  drops?: number;
  dropHz?: number;
  drone?: number[];
}

const ambience = (name: string, air: Air, seed: number) =>
  sound("Ambiences", name, 12, () => {
    const channel = (c: number) => ({ hiss: white(seed + c), filter: band(air.q) });
    const [left, right] = [channel(0), channel(1)];
    const r = random(seed + 2);
    let drop = 0;
    let when = 0;
    let side = 0.5;
    return (t) => {
      const wave = sine(0.13, t) * 0.6 + sine(0.047, t + 3) * 0.4;
      // Never near zero: the filter is unstable at negative pitches.
      const swell = Math.max(0.12, 1 - air.swell / 2 + (air.swell / 2) * wave);
      if (air.drops && r() < air.drops / SAMPLE_RATE) {
        drop = 0.3 + r() * 0.7;
        when = t;
        side = r();
      }
      const age = t - when;
      const tick =
        drop * sine((air.dropHz ?? 2000) * (0.8 + side * 0.4), age) * Math.exp(-age * 120);
      let drone = 0;
      for (const d of air.drone ?? [])
        drone += sine(d, t) * (0.5 + 0.5 * sine(0.07 + d / 4000, t)) * 0.12;
      const level = swell * (air.drone ? 0.25 : 1);
      const a = left.filter(left.hiss(), air.hz * swell) * level;
      const b = right.filter(right.hiss(), air.hz * swell) * level;
      return [a + tick * (1 - side) + drone, b + tick * side + drone];
    };
  });

export const SOUNDS: readonly StockSound[] = [
  click("Soft tap", 420, 90, 0.1, 1),
  click("Crisp click", 2400, 160, 0.35, 2),
  click("Wooden knock", 240, 70, 0.15, 3),
  click("Glass tick", 5200, 140, 0.05, 4),
  click("Keyboard key", 1500, 120, 0.7, 5),
  click("Camera shutter", 900, 55, 0.85, 6),
  click("Bubble pop", 640, 60, 0, 7),
  click("Snap", 3100, 200, 0.6, 8),
  click("Thock", 160, 80, 0.25, 9),
  click("Tick", 7000, 260, 0.2, 10),
  beeps("Confirm", [660, 990], 0.09, 18),
  beeps("Error", [220, 180], 0.14, 10, true),
  beeps("Notify", [880, 1175, 880], 0.1, 16),
  beeps("Toggle on", [523, 784], 0.05, 30),
  beeps("Toggle off", [784, 523], 0.05, 30),
  beeps("Send", [440, 660, 880, 1320], 0.045, 30),
  beeps("Coin", [988, 1319], 0.08, 9, true),
  beeps("Power up", [262, 330, 392, 523, 659, 784], 0.06, 14, true),
  beeps("Countdown", [800, 800, 800, 1600], 0.25, 12),
  beeps("Message", [1047, 1568], 0.07, 14),
  chime("Small bell", [1320], 0, 1.4),
  chime("Deep bell", [220], 0, 3, [1, 2.0, 2.76, 5.4]),
  chime("Doorbell", [659, 523], 0.35, 1.8),
  chime("Success", [523, 659, 784, 1047], 0.09, 1.6),
  chime("Sparkle", [2093, 2637, 3136, 3951, 4699], 0.05, 1.3),
  chime("Arrival", [392, 587, 784], 0.16, 2.2),
  chime("Marimba", [523, 784, 659], 0.14, 1.4, [1, 4, 10]),
  chime("Glass", [1760, 2217], 0.02, 1.8, [1, 2.32, 4.25]),
  chime("Wind chimes", [1568, 1865, 2349, 1397, 2093, 1760], 0.22, 3),
  chime("Reminder", [880, 880], 0.3, 1.6, [1, 3]),
  chime("Calm pad", [262, 330, 392], 0.01, 3, [1, 2, 3]),
  whoosh("Quick swipe", 0.25, 800, 5000, 2, 0.6, 11),
  whoosh("Slow whoosh", 1.1, 200, 2400, 2, 0.8, 12),
  whoosh("Falling whoosh", 0.7, 4000, 250, 2.5, -0.8, 13),
  whoosh("Air pass", 0.8, 900, 1600, 1, 1, 14),
  whoosh("Paper swish", 0.35, 3000, 6500, 1.2, -0.5, 15),
  whoosh("Deep sweep", 1.6, 80, 700, 3, 0.5, 16),
  whoosh("Laser swipe", 0.4, 600, 6000, 9, 0.9, 17),
  whoosh("Page turn", 0.5, 2200, 3800, 0.9, 0.3, 18),
  whoosh("Jet by", 2, 300, 1400, 4, 1, 19),
  whoosh("Cloth", 0.45, 1200, 500, 0.8, -0.4, 20),
  riser("Short riser", 1.2, 200, 1600, 0.4, 21),
  riser("Long riser", 4, 80, 1200, 0.5, 22),
  riser("Noise build", 2.5, 300, 2000, 1, 23),
  riser("Tone build", 2, 110, 880, 0, 24),
  riser("Siren rise", 1.6, 440, 1760, 0.1, 25),
  riser("Deep swell", 3, 40, 160, 0.2, 26),
  riser("Spark up", 0.8, 900, 4200, 0.6, 27),
  riser("Tension", 5, 220, 330, 0.35, 28),
  impact("Boom", 2, 45, 0.4, 2.2, 31),
  impact("Thud", 0.6, 80, 0.3, 9, 32),
  impact("Punch", 0.35, 110, 0.9, 14, 33),
  impact("Stamp", 0.4, 140, 0.7, 18, 34),
  impact("Sub drop", 2.4, 34, 0, 1.6, 35),
  impact("Door slam", 0.8, 65, 1.4, 7, 36),
  impact("Kick", 0.45, 55, 0.05, 10, 37),
  impact("Metal hit", 1.2, 320, 1.2, 4, 38),
  ambience("Rain", { hz: 3200, q: 0.6, swell: 0.1, drops: 60, dropHz: 3500 }, 41),
  ambience("Wind", { hz: 500, q: 2.5, swell: 1.4 }, 42),
  ambience("Ocean waves", { hz: 700, q: 0.7, swell: 1.8 }, 43),
  ambience("Fireplace", { hz: 260, q: 0.8, swell: 0.3, drops: 14, dropHz: 1400 }, 44),
  ambience("Room tone", { hz: 180, q: 0.5, swell: 0.05 }, 45),
  ambience("Night insects", { hz: 6000, q: 8, swell: 0.2, drops: 9, dropHz: 4800 }, 46),
  ambience("Space drone", { hz: 240, q: 4, swell: 0.6, drone: [55, 82.5, 110.4] }, 47),
  ambience("Warm pad", { hz: 900, q: 1, swell: 0.4, drone: [130.8, 196, 261.9, 329.9] }, 48),
  ambience("Stream", { hz: 1600, q: 1.4, swell: 0.5, drops: 25, dropHz: 900 }, 49),
];

/** 16-bit stereo WAV. */
export function wav(
  [left, right]: [Float32Array, Float32Array],
  rate = SAMPLE_RATE,
): Uint8Array<ArrayBuffer> {
  const frames = left.length;
  const out = new Uint8Array(44 + frames * 4);
  const view = new DataView(out.buffer);
  const tag = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  tag(0, "RIFF");
  view.setUint32(4, 36 + frames * 4, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, frames * 4, true);
  const sample = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + i * 4, sample(left[i]!), true);
    view.setInt16(46 + i * 4, sample(right[i] ?? left[i]!), true);
  }
  return out;
}
