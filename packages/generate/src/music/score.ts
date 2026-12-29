/**
 * Writes a piece: how many beats fit the asked length exactly, which part begins when, and what
 * each player does in each bar. The bars are counted from the end, so that the last chord falls on
 * a first beat and rings out until the film is over.
 */
import { type Random, random } from "../random.ts";
import {
  type Chord,
  chord,
  mod,
  restful,
  SCALES,
  type ScaleName,
  snap,
  voicing,
} from "./theory.ts";
import type { VoiceName } from "./voices.ts";

export type Part = "intro" | "verse" | "build" | "main" | "break" | "peak";
const ENERGY: Record<Part, number> = {
  intro: 0.25,
  verse: 0.5,
  build: 0.65,
  main: 0.8,
  break: 0.35,
  peak: 1,
};
export const PART_NAMES: Record<Part, string> = {
  intro: "Opening",
  verse: "First part",
  build: "Build",
  main: "Main part",
  break: "Pause",
  peak: "High point",
};

export interface Note {
  /** Seconds from the start, and how long it is held. */
  at: number;
  hold: number;
  voice: VoiceName;
  note: number;
  v: number;
  gain: number;
  pan: number;
  room: number;
  echo: number;
  /** Goes down a little whenever the kick is heard. */
  duck: boolean;
}
export interface Score {
  seconds: number;
  /** Beats a minute that the length needed; close to what was asked. */
  tempo: number;
  key: number;
  notes: Note[];
  parts: { part: Part; at: number }[];
  /** Where the last chord is struck. */
  end: number;
  kicks: number[];
  room: { size: number; damp: number };
  echo: { seconds: number; back: number };
  trim: number;
}

export interface Span {
  chord: Chord;
  /** Beats from the start of the bar. */
  at: number;
  beats: number;
}
export interface Bar {
  r: Random;
  part: Part;
  energy: number;
  /** Bars since the piece, the part and the group of four began. */
  index: number;
  inPart: number;
  phrase: number;
  first: boolean;
  last: boolean;
  /** Beats that this bar has, and that a whole one has: before the first bar there may be less. */
  beats: number;
  meter: number;
  spans: Span[];
  scale: readonly number[];
  /** Kept from bar to bar for this player. */
  memo: { last?: number[]; notes?: Motif[]; walk?: number };
  put(at: number, note: number, beats: number, v: number, pan?: number): void;
}
export type Play = (bar: Bar) => void;

export interface Player {
  voice: VoiceName;
  role: "chords" | "bass" | "tune" | "drum" | "extra";
  gain: number;
  pan?: number;
  room?: number;
  echo?: number;
  duck?: boolean;
  /** Plays when the energy lies in this range. */
  from?: number;
  to?: number;
  /** Not in these parts. */
  not?: readonly Part[];
  play: Play;
}

export interface Character {
  id: string;
  name: string;
  /** What it sounds like and what it is good for, in a few words. */
  note: string;
  words: string;
  tempo: readonly [number, number];
  /** Beats in a bar. */
  meter: number;
  scale: ScaleName;
  /** The note the scale starts on when the chords are read as written. */
  tonic: number;
  keys: readonly number[];
  /** Bars of chords, four to a line; several to choose from. */
  chords: readonly string[];
  other: readonly string[];
  /** The bar before the last chord, and the last chord. */
  close: string;
  home: string;
  /** How long the last chord rings, in seconds. */
  tail: number;
  swing?: { unit: number; by: number };
  loose?: number;
  room: { size: number; damp: number };
  /** In beats. */
  echo?: { beats: number; back: number };
  /** Air that rises before a part begins, and a cymbal on its first beat. */
  lift?: number;
  crash?: number;
  bed?: { voice: VoiceName; gain: number };
  players: readonly Player[];
  trim: number;
}

export interface MusicRequest {
  character: string;
  seconds: number;
  seed: number;
  /** -1 slower, 0 as it is meant, 1 faster; or anything between. */
  pace?: number;
  /** The most that may play, 0..1; 1 is everything. */
  fullness?: number;
}

/** Which parts follow each other, in groups of bars. */
export function plan(groups: number): Part[] {
  const short: Part[][] = [
    [],
    ["peak"],
    ["verse", "peak"],
    ["intro", "verse", "peak"],
    ["intro", "verse", "build", "peak"],
    ["intro", "verse", "build", "peak", "peak"],
    ["intro", "verse", "build", "main", "break", "peak"],
    ["intro", "verse", "verse", "build", "main", "break", "peak"],
    ["intro", "verse", "verse", "build", "main", "break", "peak", "peak"],
  ];
  const known = short[groups];
  if (known) return known;
  const out: Part[] = ["intro"];
  const round: Part[] = ["verse", "verse", "build", "main", "main", "break"];
  const rest = groups - 1 - 2;
  for (let i = 0; i < rest; i++) {
    // What does not fill a round makes the first parts longer.
    const extra = rest % round.length;
    out.push(i < extra ? (i % 2 ? "main" : "verse") : (round[(i - extra) % round.length] as Part));
  }
  return [...out, "peak", "peak"];
}

const bars = (line: string, up: number): Chord[][] =>
  line.split("|").map((bar) =>
    bar
      .trim()
      .split(/\s+/)
      .map((c) => chord(c, up)),
  );
const spansOf = (chords: Chord[], beats: number): Span[] => {
  // Two chords in a bar of three: two beats and one.
  const each =
    chords.length === 1
      ? beats
      : beats % chords.length
        ? Math.ceil(beats / 2)
        : beats / chords.length;
  return chords.map((c, i) => ({
    chord: c,
    at: i * each,
    beats: i === chords.length - 1 ? beats - i * each : each,
  }));
};

export function compose(character: Character, request: MusicRequest): Score {
  const { seconds } = request;
  const r = random(Math.imul(request.seed | 0, 2654435761) ^ hashOf(character.id));
  const pace = Math.max(-1, Math.min(1, request.pace ?? 0));
  const [slow, fast] = character.tempo;
  const asked = ((slow + fast) / 2 + r.range(-0.3, 0.3) * (fast - slow)) * (1 + pace * 0.18);
  const up = r.pick(character.keys);
  const meter = character.meter;

  const tail = Math.min(character.tail, seconds * 0.3);
  const beats = Math.max(1, Math.round(((seconds - tail) * asked) / 60));
  const beat = (seconds - tail) / beats;
  const count = Math.floor(beats / meter);
  const pickup = beats - count * meter;
  const group = count >= 16 ? 4 : count >= 6 ? 2 : 1;
  const groups = plan(Math.floor(count / group));
  // What is left over makes the opening longer.
  const over = count - groups.length * group;
  const parts: Part[] = [
    ...Array.from({ length: over }, () => groups[0] ?? ("peak" as Part)),
    ...groups.flatMap((p) => Array.from({ length: group }, () => p)),
  ];

  const main = bars(r.pick(character.chords), up);
  const other = bars(r.pick(character.other), up);
  const close = bars(character.close, up)[0] as Chord[];
  const home = chord(character.home, up);
  const scale = SCALES[character.scale].map((s) => mod(s + character.tonic + up));
  const loose = character.loose ?? 0.004;
  const limit = request.fullness ?? 1;

  const swing = (at: number) => {
    if (!character.swing) return at;
    const { unit, by } = character.swing;
    const pair = Math.floor(at / (unit * 2) + 1e-6) * unit * 2;
    const inside = (at - pair) / (unit * 2);
    const middle = 0.5 + by * 0.5;
    return (
      pair +
      unit * 2 * (inside < 0.5 ? inside * 2 * middle : middle + (inside - 0.5) * 2 * (1 - middle))
    );
  };
  const notes: Note[] = [];
  const kicks: number[] = [];
  const write = (
    p: Player,
    human: Random,
    base: number,
    at: number,
    note: number,
    hold: number,
    v: number,
    pan = 0,
  ) => {
    const start = base + swing(at) * beat;
    const time = Math.max(0, start + (start > 0 ? human.range(-loose, loose) : 0));
    if (time >= seconds - 0.05) return;
    notes.push({
      at: time,
      hold: Math.min(hold * beat, seconds - time),
      voice: p.voice,
      note,
      v: Math.max(0.08, Math.min(1, v * human.range(0.93, 1.05))),
      gain: p.gain,
      pan: Math.max(-1, Math.min(1, (p.pan ?? 0) + pan)),
      room: p.room ?? 0.2,
      echo: p.echo ?? 0,
      duck: p.duck ?? false,
    });
    if (p.role === "drum" && p.voice.toLowerCase().includes("kick")) kicks.push(time);
  };

  const starts: { part: Part; at: number }[] = [];
  const players = character.players.map((p, i) => ({
    p,
    r: random(request.seed * 131 + i * 7919 + hashOf(p.voice)),
    memo: {} as Bar["memo"],
  }));
  const barAt = (i: number) => (pickup + i * meter) * beat;
  parts.forEach((part, i) => {
    if (part !== parts[i - 1]) starts.push({ part, at: i === 0 ? 0 : barAt(i) });
  });

  const heard = (p: Player, part: Part) => {
    const e = Math.min(ENERGY[part], Math.max(0.25, limit));
    return e >= (p.from ?? 0) - 1e-6 && e <= (p.to ?? 1) + 1e-6 && !p.not?.includes(part);
  };
  // Beats before the first bar: the first chord is already there, and the bass below it.
  const opening = parts[0] ?? "peak";
  if (pickup > 0 || !parts.length)
    for (const who of players) {
      if (!["chords", "bass"].includes(who.p.role) || !heard(who.p, opening)) continue;
      const long = pickup || beats;
      who.p.play({
        r: who.r,
        part: opening,
        energy: ENERGY[opening],
        index: 0,
        inPart: 0,
        phrase: 0,
        first: true,
        last: false,
        beats: long,
        meter,
        spans: [{ chord: main[0]?.[0] ?? home, at: 0, beats: long }],
        scale,
        memo: who.memo,
        put: (at, note, hold, v, pan) =>
          at < long && write(who.p, who.r, 0, at, note, Math.min(hold, long - at), v, pan),
      });
    }

  let inPart = 0;
  parts.forEach((part, i) => {
    inPart = part === parts[i - 1] ? inPart + 1 : 0;
    const last = i === parts.length - 1 || parts[i + 1] !== part;
    const line = part === "build" || part === "break" ? other : main;
    const chords =
      i === parts.length - 1 && parts.length > 1
        ? close
        : (line[(line === other ? inPart : i) % line.length] as Chord[]);
    const base = barAt(i);
    for (const who of players) {
      if (!heard(who.p, part)) {
        delete who.memo.last;
        continue;
      }
      who.p.play({
        r: who.r,
        part,
        energy: ENERGY[part],
        index: i,
        inPart,
        phrase: inPart % 4,
        first: inPart === 0,
        last,
        beats: meter,
        meter,
        spans: spansOf(chords, meter),
        scale,
        memo: who.memo,
        put: (at, note, hold, v, pan) => write(who.p, who.r, base, at, note, hold, v, pan),
      });
    }
    const next = parts[i + 1];
    const extra = (voice: VoiceName, gain: number): Player => ({
      voice,
      role: "extra",
      gain,
      room: 0.3,
      play: () => {},
    });
    if (last && next && ENERGY[next] > ENERGY[part] && ENERGY[next] >= 0.8 && character.lift)
      write(extra("lift", character.lift), r, base, 0, 0, meter, 0.9);
    if (inPart === 0 && i > 0 && ENERGY[part] >= 0.8 && character.crash)
      write(extra("crash", character.crash), r, base, 0, 0, 1, 0.8);
  });

  // The end: everybody who was there strikes the last chord.
  const end = beats * beat;
  const final = parts[parts.length - 1] ?? "peak";
  for (const who of players) {
    const { p } = who;
    if (!heard(p, final)) continue;
    const ringing = tail / beat;
    if (p.role === "chords") {
      const low = who.memo.last?.[0] ?? 55;
      for (const [k, n] of voicing(
        home,
        low - 3,
        Math.max(3, who.memo.last?.length ?? 3),
        who.memo.last,
      ).entries())
        write(p, who.r, end, k * 0.03, n, ringing, 0.7);
    } else if (p.role === "bass") {
      const near = who.memo.walk ?? 40;
      write(p, who.r, end, 0, snap(near, [home.bass]), ringing, 0.75);
    } else if (p.role === "tune" && who.memo.walk !== undefined)
      write(p, who.r, end, 0, snap(who.memo.walk, restful(home).slice(0, 3)), ringing * 0.8, 0.7);
    else if (p.role === "drum" && (p.voice.toLowerCase().includes("kick") || p.voice === "lowTom"))
      write(p, who.r, end, 0, 0, 1, 0.9);
  }
  if (character.crash && parts.length > 2)
    write(
      { voice: "crash", role: "extra", gain: character.crash * 0.9, room: 0.3, play: () => {} },
      r,
      end,
      0,
      1,
      1,
      0.7,
    );
  if (character.bed)
    for (let at = 0; at < seconds - 0.1; at += 11.5)
      notes.push({
        at,
        hold: Math.min(12, seconds - at),
        voice: character.bed.voice,
        note: Math.round(at / 11.5) % 3,
        v: 1,
        gain: character.bed.gain,
        pan: 0,
        room: 0,
        echo: 0,
        duck: false,
      });

  notes.sort((a, b) => a.at - b.at);
  return {
    seconds,
    tempo: 60 / beat,
    key: up,
    notes,
    parts: starts,
    end,
    kicks: kicks.sort((a, b) => a - b),
    room: character.room,
    echo: {
      seconds: Math.min(1.4, (character.echo?.beats ?? 0.75) * beat),
      back: character.echo?.back ?? 0.35,
    },
    trim: character.trim,
  };
}

function hashOf(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) | 0;
  return h >>> 0;
}

// ── what a player can do ──────────────────────────────────────────────────────

const lay = (bar: Bar, span: Span, low: number, count: number, open = false) => {
  const notes = voicing(span.chord, low, count, bar.memo.last, open);
  bar.memo.last = notes;
  return notes;
};

/** Holds each chord, a little shorter than it lasts. */
export const held =
  (
    low: number,
    count: number,
    v = 0.6,
    o: { open?: boolean; short?: number; spread?: number } = {},
  ): Play =>
  (bar) => {
    for (const span of bar.spans)
      lay(bar, span, low, count, o.open).forEach((n, i, all) => {
        const pan = o.spread ? ((i / Math.max(1, all.length - 1)) * 2 - 1) * o.spread : 0;
        bar.put(span.at + i * 0.012, n, span.beats * (o.short ?? 0.98), v, pan);
      });
  };

/**
 * Chords in a rhythm: one character for each step, "X" strong, "x" as usual, "o" soft, "-" holds on,
 * "." nothing.
 */
export const chop =
  (
    low: number,
    count: number,
    rhythm: string | readonly string[],
    o: { open?: boolean; hold?: number; strum?: number } = {},
  ): Play =>
  (bar) => {
    const steps = pattern(rhythm, bar);
    const step = bar.meter / steps.length;
    const laid = bar.spans.map((s) => ({ ...s, notes: lay(bar, s, low, count, o.open) }));
    each(steps, step, (at, v, long) => {
      const span = laid.findLast((s) => s.at <= at + 1e-6) ?? laid[0];
      const down = Math.round(at / step) % 2 === 0;
      const notes = span?.notes ?? [];
      for (const [i, n] of (down ? notes : [...notes].reverse()).entries())
        bar.put(at + i * (o.strum ?? 0), n, o.hold ?? long, v);
    });
  };

/** The notes of the chord one after the other; digits count from below, "." rests. */
export const broken =
  (
    low: number,
    count: number,
    order: string | readonly string[],
    o: { v?: number; hold?: number; open?: boolean; spread?: number; accent?: number } = {},
  ): Play =>
  (bar) => {
    const line = typeof order === "string" ? order : (order[bar.phrase % order.length] as string);
    const steps = line.replaceAll(" ", "");
    const step = bar.meter / steps.length;
    const laid = bar.spans.map((s) => ({ ...s, notes: lay(bar, s, low, count, o.open) }));
    [...steps].forEach((c, i) => {
      if (c === ".") return;
      const at = i * step;
      if (at >= bar.beats - 1e-6) return;
      const span = laid.findLast((s) => s.at <= at + 1e-6) ?? laid[0];
      const notes = span?.notes ?? [];
      const k = Number.parseInt(c, 16);
      const n = (notes[k % notes.length] ?? 60) + 12 * Math.floor(k / notes.length);
      const strong = i % (o.accent ?? 4) === 0 ? 1.18 : 1;
      const pan = o.spread ? (i % 2 ? o.spread : -o.spread) * ((k + 1) / (count + 1)) : 0;
      bar.put(at, n, o.hold ?? step * 1.6, (o.v ?? 0.55) * strong * (0.75 + bar.energy * 0.3), pan);
    });
  };

/**
 * A low line: "r" root, "f" fifth, "o" octave, "t" third, "n" the step into the next bar, "-" holds
 * on, "." rests. `low` is about where the root lies.
 */
export const lowLine =
  (low: number, rhythm: string | readonly string[], v = 0.75, hold?: number): Play =>
  (bar) => {
    const steps = pattern(rhythm, bar);
    const step = bar.meter / steps.length;
    each(steps, step, (at, _v, long, c) => {
      const span = bar.spans.findLast((s) => s.at <= at + 1e-6) ?? (bar.spans[0] as Span);
      const ch = span.chord;
      const root = low + mod(ch.bass - low);
      const third = ch.tones[1] ?? ch.root;
      const fifth = ch.tones.find((t) => [6, 7, 8].includes(mod(t - ch.root))) ?? ch.root;
      const n =
        c === "f"
          ? root + mod(fifth - root) - (mod(fifth - root) > 7 ? 12 : 0)
          : c === "o"
            ? root + 12
            : c === "t"
              ? root + mod(third - root)
              : c === "n"
                ? root - (bar.r.chance(0.5) ? 2 : 1)
                : root;
      const note = c === "n" ? snap(n, bar.scale) : n;
      bar.memo.walk = root;
      bar.put(at, note, hold ?? long * 0.94, v * (at === 0 ? 1.08 : 0.96));
    });
  };

/** Four steps to each bar that walk to the next root. */
export const walking =
  (low: number, high: number, v = 0.7): Play =>
  (bar) => {
    let at = bar.memo.walk ?? low + 5;
    let up = bar.r.chance(0.5);
    for (let i = 0; i < bar.beats; i++) {
      const span = bar.spans.findLast((s) => s.at <= i) ?? (bar.spans[0] as Span);
      const start = span.at === i;
      if (start) at = snap(at, [span.chord.bass]);
      else {
        const line = i % 2 === 0 ? span.chord.tones : usable(bar.scale, span.chord);
        let next = snap(at + (up ? 2 : -2), line);
        if (next === at) next = snap(at + (up ? 4 : -4), line);
        at = next;
      }
      while (at > high) at -= 12;
      while (at < low) at += 12;
      if (at > high - 4) up = false;
      if (at < low + 4) up = true;
      bar.put(i, at, 0.92, v * (i % 2 ? 1.05 : 0.95));
      if (bar.r.chance(0.12)) bar.put(i + 0.5, at, 0.3, v * 0.5);
    }
    bar.memo.walk = at;
  };

/** Drums: like `chop`. A second list is played in the last bar of a part. */
export const beat =
  (rhythm: string | readonly string[], fill?: string | readonly string[], note = 0): Play =>
  (bar) => {
    const steps =
      fill && bar.last
        ? typeof fill === "string"
          ? fill
          : bar.r.pick(fill)
        : pattern(rhythm, bar);
    const step = bar.beats / steps.replaceAll(" ", "").length;
    each(steps.replaceAll(" ", ""), step, (at, v) => bar.put(at, note + bar.r.int(0, 2), 0.2, v));
  };

const pattern = (rhythm: string | readonly string[], bar: Bar) =>
  (typeof rhythm === "string" ? rhythm : (rhythm[bar.phrase % rhythm.length] as string)).replaceAll(
    " ",
    "",
  );
const each = (
  steps: string,
  step: number,
  hit: (at: number, v: number, long: number, c: string) => void,
) => {
  for (let i = 0; i < steps.length; i++) {
    const c = steps[i] as string;
    if (c === "." || c === "-") continue;
    let long = 1;
    while (steps[i + long] === "-") long++;
    hit(i * step, c === "X" ? 0.95 : c === "o" ? 0.38 : 0.68, long * step, c);
  }
};

// ── a tune ────────────────────────────────────────────────────────────────────

export interface Motif {
  at: number;
  beats: number;
  /** Steps of the scale away from the middle of the tune. */
  step: number;
}
/** The scale without what rubs against the chord, and with what the chord brings along. */
const usable = (scale: readonly number[], c: Chord) => {
  const foreign = c.tones.filter((t) => !scale.includes(t));
  return [
    ...scale.filter((s) => !foreign.some((t) => mod(s - t) === 1 || mod(t - s) === 1)),
    ...foreign,
  ];
};

/**
 * Two bars of an idea, then the same again a little higher, then a long note: what one can hum
 * after hearing it once. `rhythms` are bars like those of `chop`; the idea stays the same through
 * the whole piece and follows the chords.
 */
export const tune =
  (
    middle: number,
    rhythms: readonly string[],
    o: { v?: number; reach?: number; legato?: number; rest?: number } = {},
  ): Play =>
  (bar) => {
    const { r } = bar;
    const reach = o.reach ?? 5;
    if (!bar.memo.notes) {
      const notes: Motif[] = [];
      let step = r.int(-1, 2);
      const order = [r.pick(rhythms), r.pick(rhythms)];
      order.forEach((line, b) => {
        const steps = line.replaceAll(" ", "");
        each(steps, bar.beats / steps.length, (at, _v, long) => {
          notes.push({ at: at + b * bar.beats, beats: long, step });
          // Mostly to a neighbour, now and then a leap, and after a leap back again.
          const leap = r.chance(0.22);
          const way = step > reach * 0.5 ? -1 : step < -reach * 0.5 ? 1 : r.chance(0.5) ? 1 : -1;
          step += way * (leap ? r.int(2, 4) : r.chance(0.14) ? 0 : 1);
          step = Math.max(-reach, Math.min(reach, step));
        });
      });
      bar.memo.notes = notes;
    }
    const idea = bar.memo.notes;
    const four = bar.index % 4;
    const sing = (at: number, beats: number, step: number, v: number, long: boolean) => {
      const span = bar.spans.findLast((s) => s.at <= at + 1e-6) ?? (bar.spans[0] as Span);
      const free = usable(bar.scale, span.chord);
      const ladder = [...free].sort((a, b) => a - b);
      const zero = snap(middle, free);
      const i = ladder.indexOf(mod(zero));
      const k = i + step;
      const note =
        zero -
        (ladder[i] as number) +
        (ladder[mod(k, ladder.length)] as number) +
        12 * Math.floor(k / ladder.length);
      const strong = long || Math.abs(at - Math.round(at)) < 0.01;
      const sung = strong ? snap(note, restful(span.chord).slice(0, 4)) : note;
      bar.memo.walk = sung;
      bar.put(at, sung, beats * (o.legato ?? 0.95), v);
    };
    const v = (o.v ?? 0.7) * (0.8 + bar.energy * 0.2);
    if (four === 3) {
      const start = r.chance(0.5) ? 0 : 1;
      sing(start, bar.beats - start - 0.25, r.int(-2, 0), v, true);
      return;
    }
    const from = four === 1 ? bar.beats : 0;
    const lift = four === 2 ? 1 : 0;
    for (const n of idea) {
      const at = n.at - from;
      if (at < 0 || at >= bar.beats - 1e-6) continue;
      if (o.rest && r.chance(o.rest)) continue;
      sing(
        at,
        Math.min(n.beats, bar.beats - at),
        n.step + lift,
        v * (at === 0 ? 1.08 : 1),
        n.beats >= 1.5,
      );
    }
  };

/** Single notes of the chord, now and then, high up. */
export const drops =
  (low: number, high: number, chance: number, v = 0.5, step = 0.5): Play =>
  (bar) => {
    for (let at = 0; at < bar.beats - 1e-6; at += step) {
      if (!bar.r.chance(chance)) continue;
      const span = bar.spans.findLast((s) => s.at <= at + 1e-6) ?? (bar.spans[0] as Span);
      const n = snap(bar.r.int(low, high), restful(span.chord));
      bar.put(at, n, 1, v * bar.r.range(0.6, 1), bar.r.range(-0.6, 0.6));
    }
  };
