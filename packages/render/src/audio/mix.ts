/**
 * The arithmetic of mixing: pure, on whole sample positions, so preview and export give the same
 * samples and no clip drifts however long it plays.
 */
import type { AudioClip } from "@rune/motion";

/** Left and right. */
export type Stereo = [Float32Array, Float32Array];

export const stereo = (frames: number): Stereo => [
  new Float32Array(frames),
  new Float32Array(frames),
];

/** A piece of a decoded file: element 0 is frame `from` of the file at `rate`. */
export interface Pcm {
  data: Stereo;
  from: number;
  rate: number;
}

/** Seconds of ramp where sound is cut: at a clip's ends and at a loop's seam. Stops clicks. */
export const EDGE = 0.002;
/** Samples between two readings of a clip's volume curve. */
const CONTROL = 64;

/** A stretch of output samples over which a clip reads its file without wrapping. */
export interface Segment {
  /** Output samples, absolute, `to` not included. */
  from: number;
  to: number;
  /** File seconds at sample `from`. */
  position: number;
}

/**
 * The parts of output samples [start, end) that a clip sounds in, cut where a loop wraps.
 * `duration` is the file's.
 */
export function segments(
  clip: AudioClip,
  duration: number,
  start: number,
  end: number,
  rate: number,
): Segment[] {
  const first = Math.max(start, Math.ceil(clip.start * rate - 1e-6));
  const last = Math.min(end, Math.ceil(clip.end * rate - 1e-6));
  const out: Segment[] = [];
  let from = first;
  while (from < last) {
    const raw = clip.offset + (from / rate - clip.start) * clip.speed;
    if (!clip.loop) {
      out.push({ from, to: last, position: raw });
      break;
    }
    const turn = Math.floor(raw / duration + 1e-9);
    const position = Math.max(0, raw - turn * duration);
    const left = ((duration - position) / clip.speed) * rate;
    const to = Math.min(last, from + Math.max(1, Math.ceil(left - 1e-6)));
    out.push({ from, to, position });
    from = to;
  }
  return out;
}

/** File frames per output sample. */
const stepOf = (clip: AudioClip, rate: number, fileRate: number) => (clip.speed * fileRate) / rate;

/** The file frames a segment reads, with the neighbours resampling needs. */
export function sourceRange(clip: AudioClip, segment: Segment, rate: number, fileRate: number) {
  const seconds = ((segment.to - segment.from - 1) / rate) * clip.speed;
  const around = Math.ceil(REACH * widening(stepOf(clip, rate, fileRate))) + 1;
  return {
    from: Math.floor(segment.position * fileRate) - around,
    to: Math.floor((segment.position + seconds) * fileRate) + around + 1,
  };
}

/** File frames read on each side of a position, and steps of the filter's table per frame. */
const REACH = 24;
const FINE = 512;

/** Half of a Kaiser-windowed sinc: flat to about 20 kHz at 44.1 kHz, false tones below -75 dB. */
const KERNEL = (() => {
  const bessel = (x: number) => {
    let sum = 1;
    let term = 1;
    for (let k = 1; k < 40; k++) {
      term *= (x / (2 * k)) ** 2;
      sum += term;
    }
    return sum;
  };
  const beta = 8;
  const table = new Float64Array(REACH * FINE + 2);
  for (let i = 0; i <= REACH * FINE; i++) {
    const x = i / FINE;
    const sinc = i === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    table[i] = (sinc * bessel(beta * Math.sqrt(1 - (x / REACH) ** 2))) / bessel(beta);
  }
  return table;
})();

/**
 * Sound played faster must lose what would rise past hearing, or it comes back as false tones:
 * the filter widens with the speed. Beyond 8 times nothing is recognisable and the work is capped.
 */
const widening = (step: number) => Math.min(8, Math.max(1, step));

/** Both channels at a place between file frames. */
export function resample([left, right]: Stereo, x: number, step: number, out: [number, number]) {
  const near = Math.round(x);
  if (step === 1 && Math.abs(x - near) < 1e-6) {
    out[0] = left[near] ?? 0;
    out[1] = right[near] ?? 0;
    return;
  }
  const wide = widening(step);
  const scale = FINE / wide;
  const last = Math.floor(x + REACH * wide);
  let l = 0;
  let r = 0;
  let sum = 0;
  for (let i = Math.ceil(x - REACH * wide); i <= last; i++) {
    const at = Math.abs(i - x) * scale;
    const k = Math.floor(at);
    const a = KERNEL[k] as number;
    const weight = a + ((KERNEL[k + 1] as number) - a) * (at - k);
    sum += weight;
    l += (left[i] ?? 0) * weight;
    r += (right[i] ?? 0) * weight;
  }
  out[0] = l / sum;
  out[1] = r / sum;
}

/** The clip's sound before volume, balance and edges, reaching as far as its file does on both sides. */
export function bare(clip: AudioClip, duration: number): AudioClip {
  const long = 1e6;
  const { sound: _, pan: __, ...rest } = clip;
  if (clip.place) {
    const joined = { start: true, end: true };
    return { ...rest, start: -long, end: long, joined, gain: () => 1 };
  }
  const before = clip.loop ? long : clip.offset / clip.speed;
  return {
    ...rest,
    start: clip.start - before,
    end: clip.loop ? clip.end + long : clip.start + (duration - clip.offset) / clip.speed,
    offset: clip.loop ? clip.offset - before * clip.speed : 0,
    joined: { start: true, end: true },
    gain: () => 1,
  };
}

/**
 * What each side gets of a clip, read every `CONTROL` samples on an absolute grid, so that where a
 * piece begins does not change a single sample. A clip placed left or right is turned down on the
 * far side only: nothing gets louder, and in the middle everything stays as recorded.
 */
class Level {
  private block = Number.NaN;
  private readonly now: [number, number] = [0, 0];
  private readonly next: [number, number] = [0, 0];
  private readonly clip: AudioClip;
  private readonly rate: number;

  constructor(clip: AudioClip, rate: number) {
    this.clip = clip;
    this.rate = rate;
  }

  private read(sample: number, into: [number, number]) {
    const { clip, rate } = this;
    const t = Math.min(clip.end, Math.max(clip.start, sample / rate));
    const volume = clip.gain(t);
    const pan = clip.pan?.(t) ?? 0;
    into[0] = volume * (1 - Math.max(0, pan));
    into[1] = volume * (1 + Math.min(0, pan));
  }

  /** Writes the two levels at output sample `n`. */
  at(n: number, into: [number, number]) {
    const block = Math.floor(n / CONTROL);
    if (block !== this.block) {
      this.block = block;
      this.read(block * CONTROL, this.now);
      this.read((block + 1) * CONTROL, this.next);
    }
    const x = n - block * CONTROL;
    const [l, r] = this.now;
    into[0] = l + ((this.next[0] - l) * x) / CONTROL;
    into[1] = r + ((this.next[1] - r) * x) / CONTROL;
  }
}

/** Adds sound that has been through the clip's effects, with the clip's volume and edges. */
export function mixReady(
  out: Stereo,
  base: number,
  rate: number,
  clip: AudioClip,
  ready: Stereo,
  from: number,
) {
  const level = new Level(clip, rate);
  const gain: [number, number] = [0, 0];
  const ramp = EDGE * rate;
  for (let i = 0; i < ready[0].length; i++) {
    const n = from + i;
    level.at(n, gain);
    const edge = Math.min(
      1,
      clip.joined?.start ? 1 : (n - clip.start * rate) / ramp,
      clip.joined?.end ? 1 : (clip.end * rate - n) / ramp,
    );
    const open = Math.max(0, edge);
    const k = n - base;
    out[0][k] = (out[0][k] as number) + (ready[0][i] as number) * (gain[0] * open);
    out[1][k] = (out[1][k] as number) + (ready[1][i] as number) * (gain[1] * open);
  }
}

/** Adds one segment of a clip into `out`, whose element 0 is output sample `base`. */
export function mixSegment(
  out: Stereo,
  base: number,
  rate: number,
  clip: AudioClip,
  duration: number,
  segment: Segment,
  pcm: Pcm,
): void {
  const level = new Level(clip, rate);
  const gain: [number, number] = [0, 0];
  const step = stepOf(clip, rate, pcm.rate);
  const value: [number, number] = [0, 0];
  const origin = segment.position * pcm.rate - pcm.from;
  const ramp = EDGE * rate;
  const startSample = clip.start * rate;
  const endSample = clip.end * rate;
  // Samples of output from the start of the loop's turn to the segment, and the turn's length.
  const intoTurn = (segment.position / clip.speed) * rate;
  const turn = (duration / clip.speed) * rate;
  for (let n = segment.from; n < segment.to; n++) {
    level.at(n, gain);
    let edge = Math.min(
      1,
      clip.joined?.start ? 1 : (n - startSample) / ramp,
      clip.joined?.end ? 1 : (endSample - n) / ramp,
    );
    if (clip.loop) {
      const k = intoTurn + (n - segment.from);
      edge = Math.min(edge, k / ramp, (turn - k) / ramp);
    }
    const open = Math.max(0, edge);
    const [l, r] = [gain[0] * open, gain[1] * open];
    if (l === 0 && r === 0) continue;
    const x = origin + (n - segment.from) * step;
    const i = n - base;
    resample(pcm.data, x, step, value);
    out[0][i] = (out[0][i] as number) + value[0] * l;
    out[1][i] = (out[1][i] as number) + value[1] * r;
  }
}
