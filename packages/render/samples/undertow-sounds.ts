/** The sounds of the film Undertow, computed: no recording, no licence. */
export const SOUND_RATE = 48000;
const RATE = SOUND_RATE;
const TAU = Math.PI * 2;
type Voice = (t: number, i: number) => [number, number];

/** The same "random" numbers every time. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 2 ** 31 - 1;
  };
}
/** Noise through a low-pass whose corner may move. */
function hiss(seed: number) {
  const next = random(seed);
  let a = 0;
  let b = 0;
  return (corner: number) => {
    const k = 1 - Math.exp((-TAU * corner) / RATE);
    a += k * (next() - a);
    b += k * (a - b);
    return b;
  };
}
const fall = (t: number, length: number) => Math.exp(-t / length);

export type UndertowSound = "bed" | "kick" | "hit" | "rise" | "tick";
const VOICES: Record<UndertowSound, () => Voice> = {
  // D minor, held low: four slow voices an octave apart in pairs, water moving over them.
  bed() {
    const [l, r] = [hiss(3), hiss(8)];
    const notes = [36.71, 73.42, 110, 146.83, 174.61];
    return (t) => {
      let [a, b] = [0, 0];
      for (const [i, f] of notes.entries()) {
        const swell = 0.6 + 0.4 * Math.sin(TAU * (0.07 + i * 0.023) * t + i * 1.7);
        const level = (0.3 / (1 + i * 0.55)) * swell;
        a += level * Math.sin(TAU * f * 0.9985 * t + i);
        b += level * Math.sin(TAU * f * 1.0015 * t + i * 1.3);
      }
      const wash = 260 + 520 * (0.5 + 0.5 * Math.sin(TAU * 0.23 * t - 1.2)) ** 2;
      return [Math.tanh(a + l(wash) * 1.5) * 0.6, Math.tanh(b + r(wash * 1.1) * 1.5) * 0.6];
    };
  },
  kick() {
    const click = hiss(5);
    let phase = 0;
    return (t) => {
      phase += (43 + 150 * fall(t, 0.028)) / RATE;
      const v = Math.sin(TAU * phase) * fall(t, 0.2) + click(5000) * fall(t, 0.004) * 1.4;
      const out = Math.tanh(v * 1.7) * 0.72 * Math.min(1, (1 - t) * 20);
      return [out, out];
    };
  },
  hit() {
    const [l, r] = [hiss(21), hiss(22)];
    let phase = 0;
    return (t) => {
      phase += (31 + 95 * fall(t, 0.07)) / RATE;
      const low = Math.sin(TAU * phase) * fall(t, 0.85);
      const corner = 180 + 6500 * fall(t, 0.16);
      const air = fall(t, 0.55) * 2.3;
      const end = Math.min(1, (3 - t) * 2);
      return [
        Math.tanh(low * 1.5 + l(corner) * air) * 0.8 * end,
        Math.tanh(low * 1.5 + r(corner) * air) * 0.8 * end,
      ];
    };
  },
  rise() {
    const [l, r] = [hiss(31), hiss(32)];
    let phase = 0;
    return (t) => {
      const u = t / 2;
      phase += (73.42 * 2 ** (u * 2)) / RATE;
      const level = u ** 2.6 * Math.min(1, (2 - t) * 120);
      const corner = 200 * 2 ** (u * 5.2);
      const tone = Math.sin(TAU * phase) * 0.18 + Math.sin(TAU * phase * 1.501) * 0.1;
      const beat = 0.8 + 0.2 * Math.sin(TAU * (4 + 12 * u) * t);
      return [(l(corner) * 1.1 + tone) * level * beat, (r(corner) * 1.1 + tone) * level * beat];
    };
  },
  tick() {
    const next = random(40);
    let [p1, p2] = [0, 0];
    return (t) => {
      const n = next();
      // Differences leave only the bright part.
      const v = (n - 2 * p1 + p2) * 0.2 * fall(t, 0.022);
      p2 = p1;
      p1 = n;
      return [v * 0.8, v];
    };
  },
};

/** Two channels, one after the other. */
export function undertowSound(name: UndertowSound, seconds: number): Float32Array<ArrayBuffer> {
  const voice = VOICES[name]();
  const frames = Math.round(seconds * RATE);
  const data = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const [l, r] = voice(i / RATE, i);
    data[i] = l;
    data[frames + i] = r;
  }
  return data;
}
