/**
 * The picture track of a video. Encoders of graphics chips die with the browser's graphics process,
 * often noticed only many frames later. So packets are written in finished groups, each beginning
 * with a key frame, and after a failure a new encoder begins again with the first unfinished one.
 */
import {
  type EncodedPacket,
  Mp4OutputFormat,
  NullTarget,
  Output,
  type Quality,
  type VideoCodec,
  type VideoSample,
  VideoSampleSource,
  WebMOutputFormat,
} from "mediabunny";
import { ExportError } from "../types.ts";

/** Seconds from one key frame to the next. */
const GROUP = 2;
/** Encoders that may fail in a row without a single finished group. */
const TRIES = 4;

/**
 * After its graphics process died, a browser may go over to another encoder, whose pictures cannot
 * continue the file. The export has to begin again.
 */
export class EncoderChanged extends Error {}

export interface PictureTrack {
  codec: VideoCodec;
  mp4: boolean;
  quality: Quality;
  /** The pictures have opacity, which is kept beside them. */
  transparent?: boolean | undefined;
  /** Keep off the graphics chip. */
  software: boolean;
  fps: number;
  frames: number;
  /** Frame `n`, drawn anew each time it is asked for. The track closes it. */
  draw(n: number): Promise<VideoSample>;
  /** Packets in decode order, each once. */
  write(packet: EncodedPacket, meta: EncodedVideoChunkMetadata | undefined): Promise<void>;
  /** Throws when the export was cancelled. */
  check(): void;
}

const bytes = (data: AllowSharedBufferSource | undefined) =>
  !data
    ? ""
    : (ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data)
      ).join();

export async function encodePictures(track: PictureTrack): Promise<void> {
  const { codec, mp4, quality, transparent, software, fps, frames, draw, write, check } = track;
  const group = Math.max(1, Math.round(GROUP * fps));
  let written = 0;
  let failures = 0;
  /** What players need to know before the first packet; one file has room for one. */
  let described: string | null = null;

  while (written < frames) {
    const first = written;
    const held: [EncodedPacket, EncodedVideoChunkMetadata | undefined][] = [];
    const handOn = async (all: boolean) => {
      let ready = held.length;
      if (!all) {
        while (ready > 0 && held[ready - 1]?.[0].type !== "key") ready--;
        ready = Math.max(0, ready - 1);
      }
      for (const [packet, meta] of held.splice(0, ready)) {
        const config = meta?.decoderConfig;
        if (config) {
          const now = `${config.codec} ${bytes(config.description)}`;
          described ??= now;
          if (now !== described) {
            throw new EncoderChanged();
          }
        }
        try {
          await write(packet, meta);
        } catch (error) {
          check();
          const reason = error instanceof Error ? error.message : String(error);
          throw new ExportError("failed", `The video could not be written: ${reason}`);
        }
        written++;
      }
    };
    // Only its encoder is used; the packets go to the real file from here.
    const output = new Output({
      format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
      target: new NullTarget(),
    });
    const source = new VideoSampleSource({
      codec,
      quality,
      keyFrameInterval: GROUP * 2,
      latencyMode: "quality",
      ...(transparent && { alpha: "keep" as const }),
      ...(software && { hardwareAcceleration: "prefer-software" as const }),
      onEncodedPacket: (packet, meta) => held.push([packet, meta]),
    });
    output.addVideoTrack(source, {
      frameRate: fps,
      ...(transparent && { canBeTransparent: true }),
    });
    try {
      await output.start();
      for (let n = first; n < frames; n++) {
        check();
        const sample = await draw(n);
        try {
          // Resolves only when the encoder can take more.
          await source.add(sample, { keyFrame: (n - first) % group === 0 });
        } finally {
          sample.close();
        }
        await handOn(false);
      }
      await output.finalize();
      await handOn(true);
      if (written < frames) throw new Error("The encoder left out pictures.");
    } catch (error) {
      if (output.state !== "finalized") await output.cancel().catch(() => {});
      check();
      if (error instanceof ExportError || error instanceof EncoderChanged) throw error;
      failures = written > first ? 1 : failures + 1;
      if (failures >= TRIES) throw error;
    }
  }
}
