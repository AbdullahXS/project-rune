/** Plays a score into samples, a piece at a time: room, echo, and a limiter at the end. */
import { type Character, compose, type MusicRequest, type Note, type Score } from "./score.ts";
import { Bench, Filter, RATE, type Sample } from "./voices.ts";

const BLOCK = 4096;

/** A room: eight walls that throw the sound at each other and take the brightness out of it. */
export class Room {
  private lines: Float32Array[];
  private at = [0, 0, 0, 0, 0, 0, 0, 0];
  private dull = [0, 0, 0, 0, 0, 0, 0, 0];
  private back: number;
  private damp: number;
  private before: Float32Array;
  private b = 0;
  private cut = [new Filter().set(170, 0.6), new Filter().set(170, 0.6)];
  constructor(size: number, damp: number) {
    const long = [1031, 1327, 1523, 1759, 1949, 2213, 2441, 2683];
    this.lines = long.map((n) => new Float32Array(Math.round(n * (0.55 + size * 0.95))));
    this.back = 0.72 + size * 0.225;
    this.damp = 0.15 + damp * 0.55;
    this.before = new Float32Array(Math.round(RATE * (0.008 + size * 0.022)) * 2);
  }
  run(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number) {
    const { lines, at, dull, before } = this;
    const v = new Float64Array(8);
    for (let i = 0; i < n; i++) {
      const xl = before[this.b] as number;
      const xr = before[this.b + 1] as number;
      before[this.b] = inL[i] as number;
      before[this.b + 1] = inR[i] as number;
      this.b = (this.b + 2) % before.length;
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const line = lines[k] as Float32Array;
        const raw = line[at[k] as number] as number;
        const d = (dull[k] as number) + (raw - (dull[k] as number)) * (1 - this.damp);
        dull[k] = d;
        v[k] = d;
        sum += d;
      }
      sum *= 0.25;
      let l = 0;
      let r = 0;
      for (let k = 0; k < 8; k++) {
        const line = lines[k] as Float32Array;
        const p = at[k] as number;
        line[p] = ((v[k] as number) - sum) * this.back + (k % 2 ? xr : xl) * 0.5;
        at[k] = p + 1 === line.length ? 0 : p + 1;
        const s = (k & 2 ? -1 : 1) * (v[k] as number);
        if (k % 2) r += s;
        else l += s;
      }
      // Low notes would only fill the room with mud.
      this.cut[0]?.run(l);
      this.cut[1]?.run(r);
      outL[i] = (outL[i] as number) + (this.cut[0]?.high ?? 0) * 0.75;
      outR[i] = (outR[i] as number) + (this.cut[1]?.high ?? 0) * 0.75;
    }
  }
}

/** The echo goes from side to side. */
class Echo {
  private l: Float32Array;
  private r: Float32Array;
  private p = 0;
  private back: number;
  private soft = [new Filter().set(2600, 0.6), new Filter().set(2600, 0.6)];
  constructor(seconds: number, back: number) {
    const n = Math.max(64, Math.round(seconds * RATE));
    this.l = new Float32Array(n);
    this.r = new Float32Array(n);
    this.back = back;
  }
  run(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number) {
    for (let i = 0; i < n; i++) {
      const l = this.l[this.p] as number;
      const r = this.r[this.p] as number;
      this.l[this.p] =
        ((inL[i] as number) + (inR[i] as number)) * 0.5 + (this.soft[0]?.run(r) ?? 0) * this.back;
      this.r[this.p] = this.soft[1]?.run(l) ?? 0;
      this.p = this.p + 1 === this.l.length ? 0 : this.p + 1;
      outL[i] = (outL[i] as number) + l * 0.8;
      outR[i] = (outR[i] as number) + r * 0.8;
    }
  }
}

/** Sees peaks a moment before they are heard and makes room for them. */
class Limiter {
  static readonly AHEAD = 220;
  private l = new Float32Array(Limiter.AHEAD);
  private r = new Float32Array(Limiter.AHEAD);
  private need = new Float32Array(Limiter.AHEAD).fill(1);
  private p = 0;
  private g = 1;
  private top: number;
  constructor(top: number) {
    this.top = top;
  }
  step(l: number, r: number, out: [number, number]) {
    const peak = Math.max(Math.abs(l), Math.abs(r));
    this.need[this.p] = peak > this.top ? this.top / peak : 1;
    const a = this.l[this.p] as number;
    const b = this.r[this.p] as number;
    this.l[this.p] = l;
    this.r[this.p] = r;
    this.p = this.p + 1 === Limiter.AHEAD ? 0 : this.p + 1;
    let least = 1;
    // A peak can only come from the last two hundred samples; most of the time there is none.
    if (peak > this.top) this.hold = Limiter.AHEAD;
    if (this.hold > 0) {
      this.hold--;
      for (const n of this.need) if (n < least) least = n;
    }
    this.g =
      least < this.g ? this.g + (least - this.g) * 0.045 : this.g + (least - this.g) * 0.00018;
    // What is still too loud after that is cut by the last word.
    out[0] = Math.max(-this.top, Math.min(this.top, a * this.g));
    out[1] = Math.max(-this.top, Math.min(this.top, b * this.g));
  }
  private hold = 0;
}

interface Sounding {
  note: Note;
  sample: Sample;
  start: number;
}

/** What is written into the file: 16 bits, two channels, exactly `seconds` long. */
export function* play(score: Score): Generator<number, Uint8Array<ArrayBuffer>> {
  const frames = Math.round(score.seconds * RATE);
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  header(view, frames);
  const bench = new Bench();
  const room = new Room(score.room.size, score.room.damp);
  const echo = new Echo(score.echo.seconds, score.echo.back);
  const limit = new Limiter(0.89);
  const make = () => new Float32Array(BLOCK);
  const [dryL, dryR, roomL, roomR, echoL, echoR] = [make(), make(), make(), make(), make(), make()];
  const all = [dryL, dryR, roomL, roomR, echoL, echoR] as Float32Array[];
  const bass = [new Filter().set(30, 0.7), new Filter().set(30, 0.7)] as [Filter, Filter];
  // A little more air above four thousand vibrations; what is calculated is seldom bright.
  const air = [new Filter().set(4200, 0.6), new Filter().set(4200, 0.6)] as [Filter, Filter];
  let sounding: Sounding[] = [];
  let next = 0;
  let kick = 0;
  const fadeFrom = Math.max(
    score.end,
    score.seconds - Math.max(0.35, (score.seconds - score.end) * 0.55),
  );
  const pair: [number, number] = [0, 0];
  let written = 0;
  for (let from = 0; written < frames; from += BLOCK) {
    for (const b of all) b.fill(0);
    while (next < score.notes.length && (score.notes[next] as Note).at * RATE < from + BLOCK) {
      const note = score.notes[next++] as Note;
      sounding.push({
        note,
        sample: bench.note(note.voice, note.note, note.hold, note.v),
        start: Math.round(note.at * RATE),
      });
    }
    // How much the kick pushes the others down, once for the whole block of 64 samples.
    const duck = new Float32Array(BLOCK / 64);
    for (let k = 0; k < duck.length; k++) {
      const t = (from + k * 64) / RATE;
      while (kick + 1 < score.kicks.length && (score.kicks[kick + 1] as number) <= t) kick++;
      const since = t - (score.kicks[kick] ?? -9);
      duck[k] = since >= 0 ? 1 - 0.55 * Math.exp(-since * 9) : 1;
    }
    for (const s of sounding) {
      const { note, sample } = s;
      const left = sample[0];
      const right = sample[1] ?? left;
      const begin = Math.max(0, s.start - from);
      const end = Math.min(BLOCK, s.start + left.length - from);
      const turn = ((note.pan + 1) * Math.PI) / 4;
      const gl = note.gain * Math.cos(turn) * 1.2;
      const gr = note.gain * Math.sin(turn) * 1.2;
      let i = begin + from - s.start;
      for (let k = begin; k < end; k++, i++) {
        const d = note.duck ? (duck[k >> 6] as number) : 1;
        const l = (left[i] as number) * gl * d;
        const r = (right[i] as number) * gr * d;
        dryL[k] = (dryL[k] as number) + l;
        dryR[k] = (dryR[k] as number) + r;
        roomL[k] = (roomL[k] as number) + l * note.room;
        roomR[k] = (roomR[k] as number) + r * note.room;
        echoL[k] = (echoL[k] as number) + l * note.echo;
        echoR[k] = (echoR[k] as number) + r * note.echo;
      }
    }
    sounding = sounding.filter((s) => s.start + s.sample[0].length > from + BLOCK);
    echo.run(echoL, echoR, dryL, dryR, BLOCK);
    for (let k = 0; k < BLOCK; k++) {
      roomL[k] = (roomL[k] as number) + (echoL[k] as number) * 0.2;
      roomR[k] = (roomR[k] as number) + (echoR[k] as number) * 0.2;
    }
    room.run(roomL, roomR, dryL, dryR, BLOCK);
    for (let k = 0; k < BLOCK; k++) {
      bass[0].run(dryL[k] as number);
      bass[1].run(dryR[k] as number);
      const [l, r] = [bass[0].high, bass[1].high];
      air[0].run(l);
      air[1].run(r);
      limit.step(
        (l + air[0].high * 0.45) * score.trim,
        (r + air[1].high * 0.45) * score.trim,
        pair,
      );
      const i = from + k - Limiter.AHEAD;
      if (i < 0 || i >= frames) continue;
      const t = i / RATE;
      let g = Math.min(1, i / 40, (frames - 1 - i) / 60);
      if (t > fadeFrom)
        g *=
          Math.cos((Math.PI / 2) * Math.min(1, (t - fadeFrom) / (score.seconds - fadeFrom))) ** 1.5;
      view.setInt16(44 + i * 4, Math.round(pair[0] * g * 32767), true);
      view.setInt16(46 + i * 4, Math.round(pair[1] * g * 32767), true);
      written = i + 1;
    }
    yield Math.min(1, written / frames);
  }
  return bytes;
}

export function header(view: DataView, frames: number) {
  const tag = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  tag(0, "RIFF");
  view.setUint32(4, 36 + frames * 4, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, frames * 4, true);
}

/** Writes and plays in one go, for tests and short pieces. */
export function render(character: Character, request: MusicRequest): Uint8Array<ArrayBuffer> {
  const run = play(compose(character, request));
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}
