/**
 * Sound of clips whose speed changes or whose pitch is kept: slower, faster, backwards, silent at a
 * standstill. Every sample depends only on the clip and its own place in the composition, so that
 * preview and export agree and pieces of any size fit together.
 */
import type { AudioClip } from "@rune/motion";
import { EDGE, type Pcm, resample, type Stereo, stereo } from "./mix.ts";

export interface FileReader {
  rate: number;
  read(from: number, to: number): Promise<Pcm>;
}

export const isWarped = (clip: AudioClip): boolean =>
  clip.place !== undefined || (Boolean(clip.keepPitch) && clip.speed !== 1);

/** Output samples between two readings of the clip's place. */
const GRID = 64;
/** Neighbours the resampling filter reads at its widest. */
const AROUND = 200;
/** Seconds between two grains. Each lasts twice that. */
const HOP = 0.02;
/** Seconds a grain may move to meet the wave of the one before it: a whole turn of a low voice. */
const REACH = 0.01;
/** Grains between two that stay exactly in place; from there each stretch is worked out by itself. */
const BLOCK = 64;
/** Rate at which waves are compared at first. */
const COARSE = 6000;
/** Seconds of file read in one go. Anything further apart is read grain by grain. */
const LONG = 30;

/** Fades out towards a standstill, where tape would growl and a held grain would buzz. */
const awake = (speed: number) => {
  // A jump from one place to another, which is no sound at all.
  if (Math.abs(speed) > 150) return 0;
  const x = Math.min(1, Math.max(0, (Math.abs(speed) - 0.02) / 0.08));
  return x * x * (3 - 2 * x);
};

const placeOf = (clip: AudioClip) =>
  clip.place ?? ((t: number) => clip.offset + (t - clip.start) * clip.speed);

/** File frames [from, to), going round and round for a loop, with its seam smoothed. */
async function fetch(
  reader: FileReader,
  clip: AudioClip,
  duration: number,
  from: number,
  to: number,
): Promise<Stereo> {
  if (!clip.loop) return (await reader.read(from, to)).data;
  const turn = duration * reader.rate;
  const ramp = EDGE * reader.rate;
  const out = stereo(to - from);
  for (let n = Math.floor(from / turn); Math.round(n * turn) < to; n++) {
    const base = Math.round(n * turn);
    const a = Math.max(from, base);
    const b = Math.min(to, Math.round((n + 1) * turn));
    if (b <= a) continue;
    const { data } = await reader.read(a - base, b - base);
    for (let i = 0; i < b - a; i++) {
      const at = a - base + i;
      const gain = Math.min(1, at / ramp, (turn - at) / ramp);
      out[0][a - from + i] = (data[0][i] as number) * gain;
      out[1][a - from + i] = (data[1][i] as number) * gain;
    }
  }
  return out;
}

interface Grain {
  /** File frame at its middle before it is moved, and which way it is read. */
  at: number;
  way: 1 | -1;
}

/** A stretch of a file in one channel. */
interface Mono {
  data: Float32Array;
  from: number;
}

const mono = ([l, r]: Stereo, from: number): Mono => ({
  data: l.map((v, i) => (v + (r[i] as number)) / 2),
  from,
});

/** Every `q` frames as one, on a grid that does not depend on where the stretch begins. */
function coarse({ data, from }: Mono, q: number): Mono {
  const first = Math.ceil(from / q);
  const count = Math.max(0, Math.floor((from + data.length) / q) - first);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let k = 0; k < q; k++) sum += data[(first + i) * q - from + k] as number;
    out[i] = sum / q;
  }
  return { data: out, from: first };
}

/** How alike two stretches are, from -1 to 1. */
function likeness(a: Mono, i: number, da: number, b: Mono, j: number, db: number, length: number) {
  let [ab, aa, bb] = [0, 1e-9, 1e-9];
  for (let n = 0; n < length; n += 2) {
    const x = a.data[i - a.from + da * n] ?? 0;
    const y = b.data[j - b.from + db * n] ?? 0;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return ab / Math.sqrt(aa * bb);
}

/**
 * Likeness of every pair of moves of two neighbouring grains, over the time both sound. Pairs whose
 * moves differ by the same amount share their products, so each such row is one running sum.
 */
function pairs(a: Mono, b: Mono, i: number, j: number, way: 1 | -1, length: number, lags: number) {
  const size = 2 * lags + 1;
  const out = new Float32Array(size * size);
  const read = (m: Mono, at: number) => m.data[at - m.from] ?? 0;
  // For each move the stretch begins one further along the file; backwards it is its last value.
  const low = way === 1 ? 0 : -(length - 1);
  const [ai, bj] = [i - lags + low, j - lags + low];
  const total = size + length;
  const squares = (m: Mono, start: number) => {
    const sums = new Float64Array(total + 1);
    for (let n = 0; n < total; n++) sums[n + 1] = (sums[n] as number) + read(m, start + n) ** 2;
    return sums;
  };
  const [aa, bb] = [squares(a, ai), squares(b, bj)];
  for (let d = -(size - 1); d < size; d++) {
    // Move p of `a` beside move p + d of `b`.
    const p0 = Math.max(0, -d);
    const p1 = Math.min(size, size - d);
    let sum = 0;
    for (let n = 0; n < length; n++) sum += read(a, ai + p0 + n) * read(b, bj + p0 + d + n);
    for (let p = p0; p < p1; p++) {
      const q = p + d;
      const ea = (aa[p + length] as number) - (aa[p] as number);
      const eb = (bb[q + length] as number) - (bb[q] as number);
      out[p * size + q] = sum / Math.sqrt((ea + 1e-9) * (eb + 1e-9));
      sum +=
        read(a, ai + p + length) * read(b, bj + q + length) - read(a, ai + p) * read(b, bj + q);
    }
  }
  return out;
}

export class Warper {
  /** Moves of the grains of the last few blocks. */
  private readonly moves = new Map<number, { key: string; moves: Int32Array }>();

  /** Output samples [from, to) before volume and edges. */
  async render(
    clip: AudioClip,
    duration: number,
    reader: FileReader,
    rate: number,
    from: number,
    to: number,
  ): Promise<Stereo> {
    if (to <= from) return stereo(0);
    const place = placeOf(clip);
    const sound = clip.keepPitch
      ? await this.grains(clip, duration, reader, rate, place, from, to)
      : await this.tape(clip, duration, reader, rate, place, from, to);
    let block = Number.NaN;
    let [g0, g1] = [0, 0];
    const speed = (n: number) => (place((n + GRID) / rate) - place((n - GRID) / rate)) / (GRID * 2);
    for (let i = 0; i < to - from; i++) {
      const at = Math.floor((from + i) / GRID);
      if (at !== block) {
        block = at;
        g0 = awake(speed(at * GRID) * rate);
        g1 = awake(speed((at + 1) * GRID) * rate);
      }
      const gain = g0 + ((g1 - g0) * (from + i - at * GRID)) / GRID;
      sound[0][i] = (sound[0][i] as number) * gain;
      sound[1][i] = (sound[1][i] as number) * gain;
    }
    return sound;
  }

  /** The pitch follows the speed. */
  private async tape(
    clip: AudioClip,
    duration: number,
    reader: FileReader,
    rate: number,
    place: (t: number) => number,
    from: number,
    to: number,
  ): Promise<Stereo> {
    const out = stereo(to - from);
    const first = Math.floor(from / GRID);
    const places: number[] = [];
    for (let n = first; n * GRID < to + GRID; n++)
      places.push(place((n * GRID) / rate) * reader.rate);
    // Pieces close enough together to be read at once.
    const most = LONG * reader.rate;
    const value: [number, number] = [0, 0];
    for (let i = 0; i + 1 < places.length; ) {
      let [low, high] = [places[i] as number, places[i] as number];
      let end = i;
      while (end + 1 < places.length) {
        const next = places[end + 1] as number;
        if (end > i && Math.max(high, next) - Math.min(low, next) > most) break;
        low = Math.min(low, next);
        high = Math.max(high, next);
        end++;
      }
      const base = Math.floor(low) - AROUND;
      const data = await fetch(reader, clip, duration, base, Math.ceil(high) + AROUND + 1);
      for (; i < end; i++) {
        const [a, b] = [places[i] as number, places[i + 1] as number];
        let step = (b - a) / GRID;
        if (Math.abs(Math.abs(step) - 1) < 1e-7) step = Math.sign(step);
        const start = (first + i) * GRID;
        for (let k = Math.max(0, from - start); k < GRID && start + k < to; k++) {
          resample(data, a + step * k - base, Math.abs(step), value);
          out[0][start + k - from] = value[0];
          out[1][start + k - from] = value[1];
        }
      }
    }
    return out;
  }

  /** The pitch stays: short grains at their own speed, laid over each other wave on wave. */
  private async grains(
    clip: AudioClip,
    duration: number,
    reader: FileReader,
    rate: number,
    place: (t: number) => number,
    from: number,
    to: number,
  ): Promise<Stereo> {
    const hop = Math.round(rate * HOP);
    const step = reader.rate / rate;
    const reach = Math.ceil(hop * step) + AROUND;
    const grain = (k: number): Grain => {
      const t = (k * hop) / rate;
      const way = place(t + HOP / 4) < place(t - HOP / 4) ? -1 : 1;
      return { at: Math.round(place(t) * reader.rate), way };
    };
    const out = stereo(to - from);
    const [first, last] = [Math.floor(from / hop), Math.ceil(to / hop)];
    const list: (Grain & { k: number })[] = [];
    let moves: Int32Array = new Int32Array();
    for (let k = first; k <= last; k++) {
      const block = Math.floor(k / BLOCK);
      if (k === first || k === block * BLOCK) {
        moves = await this.meet(clip, duration, reader, hop * step, grain, block);
      }
      const g = grain(k);
      list.push({ k, way: g.way, at: g.at + (moves[k - block * BLOCK] as number) });
    }
    const value: [number, number] = [0, 0];
    const read = await stretches(
      reader,
      clip,
      duration,
      list.map((g) => g.at),
      reach,
    );
    for (const [n, g] of list.entries()) {
      const { data, base } = read(n);
      const middle = g.k * hop;
      for (let i = Math.max(from, middle - hop); i < Math.min(to, middle + hop); i++) {
        const weight = Math.cos(((i - middle) / hop) * (Math.PI / 2)) ** 2;
        resample(data, g.at - base + g.way * (i - middle) * step, step, value);
        out[0][i - from] = (out[0][i - from] as number) + value[0] * weight;
        out[1][i - from] = (out[1][i - from] as number) + value[1] * weight;
      }
    }
    return out;
  }

  /**
   * How far each grain of a block moves so that neighbours meet in the same turn of the wave: the
   * best way from the block's first grain to the next block's, neither of which moves.
   */
  private async meet(
    clip: AudioClip,
    duration: number,
    reader: FileReader,
    /** File frames between two grains at normal speed. */
    hop: number,
    grain: (k: number) => Grain,
    block: number,
  ): Promise<Int32Array> {
    const list = Array.from({ length: BLOCK + 1 }, (_, n) => grain(block * BLOCK + n));
    const key = `${clip.assetId} ${hop} ${clip.loop} ${list.map((g) => g.at * g.way).join()}`;
    const kept = this.moves.get(block);
    if (kept?.key === key) return kept.moves;
    const q = Math.max(1, Math.round(reader.rate / COARSE));
    const lags = Math.round((REACH * reader.rate) / q);
    const size = 2 * lags + 1;
    const length = Math.floor(hop / q);
    const reach = Math.ceil(hop) + (lags + 4) * q;
    const read = await stretches(
      reader,
      clip,
      duration,
      list.map((g) => g.at),
      reach,
    );
    const fine = list.map((_, n) => {
      const { data, base } = read(n);
      return { data, base };
    });
    // One stretch may serve all grains; it is folded to one channel only once.
    const folded = new Map<Stereo, { full: Mono; rough: Mono }>();
    const of = (n: number) => {
      const { data, base } = fine[n] as { data: Stereo; base: number };
      let found = folded.get(data);
      if (!found) {
        const full = mono(data, base);
        found = { full, rough: coarse(full, q) };
        folded.set(data, found);
      }
      return found;
    };
    // The best sum of likenesses up to each move of a grain, and the move before it on that way.
    let best = new Float64Array(size).fill(Number.NEGATIVE_INFINITY);
    best[lags] = 0;
    const back: Uint16Array[] = [];
    const shy = (p: number) => (0.002 * Math.abs(p - lags)) / lags;
    for (let n = 1; n <= BLOCK; n++) {
      const [a, b] = [list[n - 1] as Grain, list[n] as Grain];
      const next = new Float64Array(size).fill(Number.NEGATIVE_INFINITY);
      const from = new Uint16Array(size);
      const alike =
        a.way === b.way
          ? pairs(
              of(n - 1).rough,
              of(n).rough,
              Math.round(a.at / q),
              Math.round((b.at - b.way * hop) / q),
              a.way,
              length,
              lags,
            )
          : null;
      for (let p = 0; p < size; p++) {
        const so = best[p] as number;
        if (so === Number.NEGATIVE_INFINITY) continue;
        for (let r = 0; r < size; r++) {
          const sum = so + (alike ? (alike[p * size + r] as number) : 0) - shy(r);
          if (sum > (next[r] as number)) {
            next[r] = sum;
            from[r] = p;
          }
        }
      }
      best = next;
      back.push(from);
    }
    const moves = new Int32Array(BLOCK + 1);
    for (let n = BLOCK, p = lags; n > 0; n--) {
      p = (back[n - 1] as Uint16Array)[p] as number;
      moves[n - 1] = (p - lags) * q;
    }
    // Then to the very frame, one after another.
    const frames = Math.floor(hop);
    const meets = (n: number, move: number, before: number) => {
      const [a, b] = [list[n - 1] as Grain, list[n] as Grain];
      const start = Math.round(b.at + move - b.way * hop);
      return likeness(of(n - 1).full, a.at + before, a.way, of(n).full, start, b.way, frames);
    };
    for (let n = 1; n < BLOCK; n++) {
      const rough = moves[n] as number;
      let top = Number.NEGATIVE_INFINITY;
      for (let d = -q; d <= q; d++) {
        const move = rough + d;
        const score =
          meets(n, move, moves[n - 1] as number) +
          (n === BLOCK - 1 ? meets(BLOCK, 0, move) : 0) -
          1e-6 * Math.abs(move);
        if (score > top) {
          top = score;
          moves[n] = move;
        }
      }
    }
    this.moves.set(block, { key, moves });
    for (const old of this.moves.keys()) {
      if (this.moves.size <= 4) break;
      if (old !== block) this.moves.delete(old);
    }
    return moves;
  }
}

/** What lies around each of some places in a file: in one read when they are close together. */
async function stretches(
  reader: FileReader,
  clip: AudioClip,
  duration: number,
  places: readonly number[],
  reach: number,
): Promise<(n: number) => { data: Stereo; base: number }> {
  const [low, high] = [Math.min(...places) - reach, Math.max(...places) + reach + 1];
  if (high - low <= LONG * reader.rate) {
    const whole = { data: await fetch(reader, clip, duration, low, high), base: low };
    return () => whole;
  }
  const each: { data: Stereo; base: number }[] = [];
  for (const at of places) {
    const base = at - reach;
    each.push({ data: await fetch(reader, clip, duration, base, at + reach + 1), base });
  }
  return (n) => each[n] as { data: Stereo; base: number };
}
