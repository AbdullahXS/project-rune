/**
 * One decoder walking through one video. Forward in small steps decodes in order, with the next
 * frame waiting; a jump restarts at the key frame before it. Frames are closed as soon as they
 * have been passed. Backwards every step would be such a jump, so then the frames on the way to
 * where it stands are kept and shown one after another.
 */
import { EncodedPacketSink, type InputVideoTrack, VideoSample, VideoSampleSink } from "mediabunny";
import type { Retag } from "./colour.ts";

/** Seconds ahead beyond which looking for a later key frame to start from is worth it. */
const JUMP = 1;
/** Memory for frames kept on the way backwards, and how many there may be. */
const PAST_BYTES = 160_000_000;
const PAST_FRAMES = 48;

/** The same frame in memory of its own: a decoder has only a few to lend. */
async function keep(sample: VideoSample): Promise<VideoSample> {
  const { format } = sample;
  if (!format) return sample.clone();
  const data = new Uint8Array(sample.allocationSize());
  const layout = await sample.copyTo(data);
  return new VideoSample(data, {
    format,
    layout,
    codedWidth: sample.visibleRect.width,
    codedHeight: sample.visibleRect.height,
    displayWidth: sample.squarePixelWidth,
    displayHeight: sample.squarePixelHeight,
    rotation: sample.rotation,
    flip: sample.flip,
    timestamp: sample.timestamp,
    duration: sample.duration,
    colorSpace: sample.colorSpace,
  });
}

export class FrameStream {
  /** The frame showing at the last time asked for. */
  current: VideoSample | null = null;
  /** The last time asked for, in the file's timestamps. */
  time = Number.NEGATIVE_INFINITY;
  private next: VideoSample | null = null;
  /** Frames before `current`, the nearest last: `current` moves back through them. */
  private past: VideoSample[] = [];
  /** On the way backwards: when the frame after `current` begins. */
  private until = Number.POSITIVE_INFINITY;
  /** How many decoders were started, for tests. */
  starts = 0;
  private iterator: AsyncGenerator<VideoSample> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private wanted: number | null = null;
  private pumping = false;
  private disposed = false;
  private readonly sink: VideoSampleSink;
  private readonly packets: EncodedPacketSink;
  private readonly first: number;

  private readonly retag: Retag;

  constructor(track: InputVideoTrack, firstTimestamp: number, retag: Retag) {
    this.retag = retag;
    this.sink = new VideoSampleSink(track);
    this.packets = new EncodedPacketSink(track);
    this.first = firstTimestamp;
  }

  /** Resolves once `current` is the frame showing at `time`. */
  seek(time: number): Promise<void> {
    this.time = time;
    const run = this.queue.then(() => this.advance(time));
    this.queue = run.catch(() => {});
    return run;
  }

  /**
   * Best effort, without waiting: only the latest time asked for is decoded, and `arrived` is
   * called when its frame is there.
   */
  want(time: number, arrived: () => void, failed: (error: unknown) => void): void {
    this.time = time;
    this.wanted = time;
    if (this.pumping) return;
    this.pumping = true;
    void (async () => {
      while (this.wanted !== null && !this.disposed) {
        const target = this.wanted;
        this.wanted = null;
        const before = this.current?.timestamp;
        const run = this.queue.then(() => this.advance(target));
        this.queue = run.catch(() => {});
        await run;
        if (this.current && this.current.timestamp !== before) arrived();
      }
    })()
      .catch((error) => {
        if (!this.disposed) failed(error);
      })
      .finally(() => {
        this.pumping = false;
      });
  }

  private async advance(time: number): Promise<void> {
    if (this.disposed) return;
    if (this.current && time < this.current.timestamp && (await this.back(time))) return;
    if (await this.mustRestart(time)) await this.restart(time);
    while (this.next && this.next.timestamp <= time && !this.disposed) {
      this.current?.close();
      this.current = this.next;
      this.next = null;
      this.next = await this.pull();
    }
  }

  /** One step backwards; false when the frame has to be found as after a jump. */
  private async back(time: number): Promise<boolean> {
    const { current } = this;
    if (!current || current.timestamp - time > JUMP) return false;
    if (!this.past.some((p) => p.timestamp <= time)) await this.collect(time);
    while (this.past.length && (this.current?.timestamp ?? Number.POSITIVE_INFINITY) > time) {
      this.until = this.current?.timestamp ?? this.until;
      this.current?.close();
      this.current = this.past.pop() as VideoSample;
    }
    return this.current !== null && this.current.timestamp <= time;
  }

  /** Decodes up to `time` once more and keeps the last frames, the one showing then included. */
  private async collect(time: number): Promise<void> {
    // Whoever goes on forwards from here begins afresh.
    this.next?.close();
    this.next = null;
    await this.iterator?.return(undefined);
    this.iterator = null;
    this.forget();
    this.starts++;
    this.until = Number.POSITIVE_INFINITY;
    const each = this.current?.duration || 1 / 30;
    let most = PAST_FRAMES;
    for await (const raw of this.sink.samples(Math.max(this.first, time - most * each))) {
      if (this.disposed || raw.timestamp > time) {
        this.until = raw.timestamp;
        raw.close();
        break;
      }
      const sample = await this.retag(raw);
      const kept = await keep(sample);
      sample.close();
      // Without their values the frames stay with the decoder, which has only a few to lend.
      most = kept.format
        ? Math.max(4, Math.min(PAST_FRAMES, Math.floor(PAST_BYTES / kept.allocationSize())))
        : 4;
      this.past.push(kept);
      while (this.past.length > most) this.past.shift()?.close();
    }
    if (!this.past.length) return;
    this.current?.close();
    this.current = this.past.pop() as VideoSample;
  }

  private forget() {
    for (const sample of this.past) sample.close();
    this.past = [];
  }

  private async mustRestart(time: number): Promise<boolean> {
    const { current } = this;
    if (!current) return true;
    // On the way backwards the same frame may be asked for again.
    if (!this.iterator) return time < current.timestamp || time >= this.until;
    // Before the first frame there is nothing earlier to go back to.
    if (time < current.timestamp) return current.timestamp > this.first + 1e-6;
    if (time - current.timestamp <= JUMP) return false;
    if (this.next && time < this.next.timestamp) return false;
    const key = await this.packets.getKeyPacket(time);
    return key !== null && key.timestamp > current.timestamp + JUMP / 2;
  }

  private async restart(time: number): Promise<void> {
    await this.clear();
    this.starts++;
    this.iterator = this.sink.samples(time);
    this.current = await this.pull();
    this.next = this.current ? await this.pull() : null;
  }

  private async pull(): Promise<VideoSample | null> {
    const result = await this.iterator?.next();
    if (!result || result.done) return null;
    const sample = await this.retag(result.value);
    if (this.disposed) {
      sample.close();
      return null;
    }
    return sample;
  }

  private async clear(): Promise<void> {
    this.current?.close();
    this.next?.close();
    this.current = this.next = null;
    this.forget();
    const { iterator } = this;
    this.iterator = null;
    await iterator?.return(undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.queue = this.queue.then(() => this.clear()).catch(() => {});
  }
}
