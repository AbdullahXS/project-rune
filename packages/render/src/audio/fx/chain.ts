/**
 * The sound effects of one clip as they are heard: pieces are asked for in order while playing, and
 * from anywhere after a jump. Then the chain runs up to the place first, so that a preview begun in
 * the middle sounds as the export does there.
 */
import type { SoundFx } from "@rune/document";
import { type Stereo, stereo } from "../mix.ts";
import { Compressor } from "./compressor.ts";
import { Denoiser, FRAME, HOP } from "./denoise.ts";
import { Equaliser } from "./eq.ts";

/** Output samples [from, to) of the clip before its effects. May ask for more than the clip has. */
export type Dry = (from: number, to: number) => Promise<Stereo>;

/** Seconds of run-up: the slowest part, a long release, has settled by then or nearly so. */
const RUN_UP = 1.5;

export const hasFx = (fx: SoundFx | undefined): fx is SoundFx =>
  Boolean(
    fx &&
      ((fx.noise && !fx.noise.off && fx.noise.amount > 0) ||
        (fx.eq && !fx.eq.off && fx.eq.bands.length) ||
        (fx.comp && !fx.comp.off)),
  );

export class Chain {
  private readonly fx: SoundFx;
  private readonly rate: number;
  private readonly noise: Float64Array | null;
  /** Next output sample, or NaN before the first. */
  private at = Number.NaN;
  private denoiser: Denoiser | null = null;
  private eq: Equaliser | null = null;
  private comp: Compressor | null = null;
  /** Frames that reach past the last piece: `tail` begins at sample `tailAt`. */
  private tail: Stereo = stereo(0);
  private tailAt = 0;
  private nextFrame = 0;
  /** The last piece given out. */
  private past: Stereo = stereo(0);
  private pastAt = Number.NaN;

  constructor(fx: SoundFx, rate: number, noise: Float64Array | null) {
    this.fx = fx;
    this.rate = rate;
    this.noise = noise;
  }

  private start(from: number) {
    const { noise, eq, comp } = this.fx;
    const cleans = noise && !noise.off && noise.amount > 0 && this.noise;
    this.denoiser = cleans ? new Denoiser(cleans, noise.amount) : null;
    this.eq = eq && !eq.off ? new Equaliser(eq.bands, this.rate) : null;
    this.comp = comp && !comp.off ? new Compressor(comp, this.rate) : null;
    this.at = from;
    // Frames lie on one grid for the whole clip wherever playing starts.
    this.nextFrame = Math.floor((from - FRAME) / HOP) * HOP + HOP;
    this.tail = stereo(0);
    this.tailAt = from;
  }

  private async clean(denoiser: Denoiser, dry: Dry, from: number, to: number): Promise<Stereo> {
    const frames: number[] = [];
    for (; this.nextFrame < to; this.nextFrame += HOP) frames.push(this.nextFrame);
    const first = frames[0] ?? from;
    const until = Math.max(to, (frames.at(-1) ?? from) + FRAME);
    const input = await dry(first, until);
    const sum = stereo(until - from);
    for (const c of [0, 1] as const) sum[c].set(this.tail[c].subarray(from - this.tailAt), 0);
    for (const f of frames) denoiser.frame(input, f - first, sum, f - from);
    this.tail = [sum[0].slice(to - from), sum[1].slice(to - from)];
    this.tailAt = to;
    return [sum[0].slice(0, to - from), sum[1].slice(0, to - from)];
  }

  private async piece(dry: Dry, from: number, to: number): Promise<Stereo> {
    const sound = this.denoiser
      ? await this.clean(this.denoiser, dry, from, to)
      : await dry(from, to);
    this.eq?.process(sound);
    this.comp?.process(sound);
    this.at = to;
    return sound;
  }

  /** Output samples [from, to) with the effects. */
  async render(dry: Dry, from: number, to: number): Promise<Stereo> {
    // Pieces overlap by what the limiter looks ahead: that part has been made already.
    if (from >= this.pastAt && from <= this.at) {
      const ready = Math.min(to, this.at);
      const next = to > this.at ? await this.piece(dry, this.at, to) : stereo(0);
      const out = stereo(to - from);
      for (const c of [0, 1] as const) {
        out[c].set(this.past[c].subarray(from - this.pastAt, ready - this.pastAt), 0);
        out[c].set(next[c], ready - from);
      }
      return this.keep(out, from);
    }
    const settle = Math.max(RUN_UP, ((this.fx.comp?.release ?? 0) * 4) / 1000);
    const begin = from - Math.round(settle * this.rate);
    this.start(begin);
    await this.piece(dry, begin, from);
    return this.keep(await this.piece(dry, from, to), from);
  }

  private keep(sound: Stereo, from: number): Stereo {
    this.past = [sound[0].slice(), sound[1].slice()];
    this.pastAt = from;
    return sound;
  }
}
