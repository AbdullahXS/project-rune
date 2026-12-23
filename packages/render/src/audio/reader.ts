/** Decoded sound of one file, a window at a time: in order while playing, restarted on a jump. */
import { type AudioSample, AudioSampleSink, type Input, type InputAudioTrack } from "mediabunny";
import { openInput, startOf } from "../media/open.ts";
import { type Pcm, type Stereo, stereo } from "./mix.ts";

/** Seconds decoded before a jump's target, so the decoder has settled when it gets there. */
const PREROLL = 0.15;
/** Seconds kept behind the last read. */
const KEEP = 2;

interface Piece {
  from: number;
  data: Stereo;
}

/** Two channels of whatever the file has: mono in both, surround folded towards the front. */
function toStereo(sample: AudioSample): Stereo {
  const { numberOfChannels: channels, numberOfFrames: frames } = sample;
  const plane = (index: number) => {
    const out = new Float32Array(frames);
    sample.copyTo(out, { planeIndex: index, format: "f32-planar" });
    return out;
  };
  const left = plane(0);
  if (channels === 1) return [left, left];
  const right = plane(1);
  if (channels >= 6) {
    // L R C LFE Ls Rs
    const [centre, back, backRight] = [plane(2), plane(4), plane(5)];
    for (let i = 0; i < frames; i++) {
      const c = (centre[i] as number) * Math.SQRT1_2;
      left[i] = (left[i] as number) + c + (back[i] as number) * Math.SQRT1_2;
      right[i] = (right[i] as number) + c + (backRight[i] as number) * Math.SQRT1_2;
    }
  }
  return [left, right];
}

export class PcmReader {
  private pieces: Piece[] = [];
  private iterator: AsyncGenerator<AudioSample> | null = null;
  /** Frame after the last one decoded. */
  private end = 0;
  private finished = false;
  /** Reads wait for each other: after a jump the player asks while the last answer is on its way. */
  private queue: Promise<unknown> = Promise.resolve();

  private readonly input: Input;
  private readonly sink: AudioSampleSink;
  private readonly origin: number;
  /** Frames per second of what the decoder gives. */
  readonly rate: number;

  private constructor(input: Input, track: InputAudioTrack, origin: number, rate: number) {
    this.input = input;
    this.sink = new AudioSampleSink(track);
    this.origin = origin;
    this.rate = rate;
  }

  /** Null for a file without sound. Throws when this device cannot decode it. */
  static async open(file: Blob): Promise<PcmReader | null> {
    const input = openInput(file);
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) {
        input.dispose();
        return null;
      }
      // The decoder's rate, which for some codecs is not the one the file declares.
      const samples = new AudioSampleSink(track).samples();
      const { value: first } = await samples.next();
      if (!first) throw new Error("The sound cannot be decoded");
      const rate = first.sampleRate;
      first.close();
      await samples.return(undefined);
      return new PcmReader(input, track, await startOf(input), rate);
    } catch (error) {
      input.dispose();
      throw error;
    }
  }

  /** Frames [from, to) of the file; silence where it has none. */
  read(from: number, to: number): Promise<Pcm> {
    const run = this.queue.then(() => this.readNow(from, to));
    this.queue = run.catch(() => {});
    return run;
  }

  private async readNow(from: number, to: number): Promise<Pcm> {
    const start = this.pieces[0]?.from ?? this.end;
    if (!this.iterator || from < start || from > this.end + KEEP * this.rate) {
      // Frames before the first are silence; nothing earlier than it can be decoded.
      if (!this.iterator || start > 0 || from > this.end) await this.restart(from);
    }
    while (this.end < to && !this.finished) await this.pull();
    const data = stereo(Math.max(0, to - from));
    for (const piece of this.pieces) {
      const length = piece.data[0].length;
      const a = Math.max(from, piece.from);
      const b = Math.min(to, piece.from + length);
      if (b <= a) continue;
      for (const c of [0, 1] as const) {
        data[c].set(piece.data[c].subarray(a - piece.from, b - piece.from), a - from);
      }
    }
    const old = from - KEEP * this.rate;
    while (this.pieces[0] && this.pieces[0].from + this.pieces[0].data[0].length < old) {
      this.pieces.shift();
    }
    return { data, from, rate: this.rate };
  }

  private async restart(from: number) {
    await this.iterator?.return(undefined);
    this.pieces = [];
    this.finished = false;
    const at = Math.max(0, from / this.rate - PREROLL);
    this.end = Math.floor(at * this.rate);
    // Before the first sample too, so that priming and late starts keep their timestamps.
    this.iterator = this.sink.samples(at > 0 ? at + this.origin : undefined);
  }

  private async pull() {
    const result = await this.iterator?.next();
    if (!result || result.done) {
      this.finished = true;
      return;
    }
    const sample = result.value;
    try {
      let at = Math.round((sample.timestamp - this.origin) * this.rate);
      // Some containers round timestamps; samples that follow each other are joined exactly.
      if (this.pieces.length && Math.abs(at - this.end) <= this.rate * 0.002) at = this.end;
      this.pieces.push({ from: at, data: toStereo(sample) });
      this.end = at + sample.numberOfFrames;
    } finally {
      sample.close();
    }
  }

  async dispose() {
    await this.queue;
    await this.iterator?.return(undefined);
    this.iterator = null;
    this.pieces = [];
    this.input.dispose();
  }
}
