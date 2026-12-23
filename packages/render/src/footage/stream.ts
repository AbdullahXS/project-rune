/**
 * One decoder walking through one video. Forward in small steps decodes in order, with the next
 * frame waiting; a jump restarts at the key frame before it. Frames are closed as soon as they
 * have been passed.
 */
import {
  EncodedPacketSink,
  type InputVideoTrack,
  type VideoSample,
  VideoSampleSink,
} from "mediabunny";
import type { Retag } from "./colour.ts";

/** Seconds ahead beyond which looking for a later key frame to start from is worth it. */
const JUMP = 1;

export class FrameStream {
  /** The frame showing at the last time asked for. */
  current: VideoSample | null = null;
  /** The last time asked for, in the file's timestamps. */
  time = Number.NEGATIVE_INFINITY;
  private next: VideoSample | null = null;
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
    if (await this.mustRestart(time)) await this.restart(time);
    while (this.next && this.next.timestamp <= time && !this.disposed) {
      this.current?.close();
      this.current = this.next;
      this.next = null;
      this.next = await this.pull();
    }
  }

  private async mustRestart(time: number): Promise<boolean> {
    const { current } = this;
    if (!this.iterator || !current) return true;
    // Before the first frame there is nothing earlier to go back to.
    if (time < current.timestamp) return current.timestamp > this.first + 1e-6;
    if (time - current.timestamp <= JUMP) return false;
    if (this.next && time < this.next.timestamp) return false;
    const key = await this.packets.getKeyPacket(time);
    return key !== null && key.timestamp > current.timestamp + JUMP / 2;
  }

  private async restart(time: number): Promise<void> {
    await this.clear();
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
    const { iterator } = this;
    this.iterator = null;
    await iterator?.return(undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.queue = this.queue.then(() => this.clear()).catch(() => {});
  }
}
