/** Chords, scales and how one chord moves into the next. Pitches are MIDI numbers. */
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUALITY: Record<string, readonly number[]> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "5": [0, 7],
  "6": [0, 4, 7, 9],
  "69": [0, 4, 7, 9, 14],
  "7": [0, 4, 7, 10],
  "9": [0, 4, 7, 10, 14],
  "13": [0, 4, 10, 14, 21],
  "7sus4": [0, 5, 7, 10],
  "7b9": [0, 4, 7, 10, 13],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  m6: [0, 3, 7, 9],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  m7b5: [0, 3, 6, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
};

export interface Chord {
  symbol: string;
  root: number;
  bass: number;
  /** Pitch classes, the root first, in the order of their importance as written. */
  tones: readonly number[];
}

const pitch = (name: string): [number, string] => {
  let at = LETTER[name[0] ?? ""];
  if (at === undefined) throw new Error(`Not a chord: ${name}`);
  let i = 1;
  for (; name[i] === "#" || (name[i] === "b" && i === 1); i++) at += name[i] === "#" ? 1 : -1;
  return [at, name.slice(i)];
};

/** Reads "Fmaj7", "Bb/D" or "Dm9"; `up` moves it by half tones. */
export function chord(symbol: string, up = 0): Chord {
  const [above, below] = symbol.split("/");
  const [root, rest] = pitch(above ?? "");
  const steps = QUALITY[rest];
  if (!steps) throw new Error(`Unknown chord: ${symbol}`);
  const bass = below ? pitch(below)[0] : root;
  return {
    symbol,
    root: mod(root + up),
    bass: mod(bass + up),
    tones: steps.map((s) => mod(root + up + s)),
  };
}
export const mod = (v: number, n = 12) => ((v % n) + n) % n;
export const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  pentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
} as const;
export type ScaleName = keyof typeof SCALES;

/** The pitch of a class nearest to `near`. */
export const nearest = (pitchClass: number, near: number) => {
  const d = mod(pitchClass - near);
  return near + (d > 6 ? d - 12 : d);
};

/**
 * A chord laid out from `low` upwards, in the order that moves least from the last one, so that
 * the voices walk instead of jumping.
 */
export function voicing(
  c: Chord,
  low: number,
  count: number,
  last?: readonly number[],
  open = false,
): number[] {
  const classes = [...c.tones];
  // Of a rich chord the bass already has the root; without it nothing rubs. Otherwise the fifth goes.
  const rich = c.tones.length > 4 || classes.some((t) => mod(t - c.root) === 11);
  while (classes.length > count && classes.length > 3) {
    const root = rich ? classes.findIndex((t) => mod(t - c.root) === 0) : -1;
    const fifth = classes.findIndex((t) => mod(t - c.root) === 7);
    classes.splice(root >= 0 ? root : Math.max(0, fifth), 1);
  }
  let best: number[] = [];
  let least = Number.POSITIVE_INFINITY;
  for (const first of classes) {
    let at = low + mod(first - low);
    const notes = [at];
    const rest = classes.filter((t) => t !== first).sort((a, b) => mod(a - first) - mod(b - first));
    for (let i = 0; notes.length < count; i++) {
      const next = i < rest.length ? (rest[i] as number) : (notes[i - rest.length] as number);
      at += mod(next - at) || 12;
      notes.push(at);
    }
    if (open && notes.length > 3) {
      const moved = notes.splice(notes.length - 2, 1)[0] as number;
      notes.push(moved - 12);
      notes.sort((a, b) => a - b);
    }
    const cost = last?.length
      ? notes.reduce(
          (sum, n, i) => sum + Math.abs(n - (last[Math.min(i, last.length - 1)] ?? n)),
          0,
        )
      : Math.abs((notes[0] as number) - low);
    // Small seconds sound like a mistake at the bottom and are only just bearable above.
    const rub = notes.reduce(
      (sum, n, k) => sum + (k > 0 && n - (notes[k - 1] as number) === 1 ? (n < 60 ? 18 : 12) : 0),
      0,
    );
    if (cost + rub < least) {
      least = cost + rub;
      best = notes;
    }
  }
  return best;
}

/** The notes of a chord that can be held above it: none lies a semitone over another one. */
export const restful = (c: Chord) => {
  const calm = c.tones.filter((t) => !c.tones.some((o) => mod(t - o) === 1));
  return calm.length > 1 ? calm : c.tones;
};

/** The nearest note to `near` that is in the chord, or else in the scale. */
export function snap(near: number, classes: readonly number[]): number {
  let best = near;
  let least = 99;
  for (const c of classes) {
    const n = nearest(c, near);
    if (Math.abs(n - near) < least) {
      least = Math.abs(n - near);
      best = n;
    }
  }
  return best;
}
