import {
  canEncodeVideo,
  EncodedVideoPacketSource,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  type StreamTargetChunk,
  type VideoCodec,
  VideoSample,
  WebMOutputFormat,
} from "mediabunny";
import {
  ExportError,
  type ExportQuality,
  type ExportRequest,
  SCENE_SAMPLES,
  type VideoFormat,
} from "../types.ts";
import { breathe, openSession, readFrame } from "./common.ts";
import { type FileOut, inMemory, Writer } from "./out.ts";
import { EncoderChanged, encodePictures } from "./pictures.ts";
import { filmSound, videoSound } from "./sound.ts";
import { rgbaToI420A, rgbToI420 } from "./yuv.ts";

const FORMATS: Record<VideoFormat, { codec: VideoCodec; mp4: boolean; weight: number }> = {
  "mp4-h264": { codec: "avc", mp4: true, weight: 1 },
  "mp4-hevc": { codec: "hevc", mp4: true, weight: 0.7 },
  "mp4-av1": { codec: "av1", mp4: true, weight: 0.6 },
  "webm-vp9": { codec: "vp9", mp4: false, weight: 0.75 },
  "webm-av1": { codec: "av1", mp4: false, weight: 0.6 },
};

/** Bits per pixel and frame for H.264: enough that gradients and grain survive. */
const DENSITY: Record<ExportQuality, number> = { standard: 0.12, high: 0.25, master: 0.6 };

export function bitrate(
  format: VideoFormat,
  quality: ExportQuality,
  width: number,
  height: number,
  fps: number,
): number {
  // Doubling the frame rate does not double what is new in each picture.
  const rate = 30 * (fps / 30) ** 0.6;
  const bits = width * height * rate * DENSITY[quality] * FORMATS[format].weight;
  return Math.round(Math.max(500_000, bits));
}

const BT709 = {
  primaries: "bt709",
  transfer: "bt709",
  matrix: "bt709",
  fullRange: false,
} as const;

/**
 * What this device can encode at this size. Odd sizes are tried as the export makes them: even.
 * With `sound`, only what can hold it.
 */
export async function videoFormats(
  width: number,
  height: number,
  fps: number,
  sound = false,
): Promise<VideoFormat[]> {
  const w = Math.max(2, width - (width % 2));
  const h = Math.max(2, height - (height % 2));
  const all = Object.keys(FORMATS) as VideoFormat[];
  const usable = await Promise.all(
    all.map((format) =>
      canEncodeVideo(FORMATS[format].codec, {
        width: w,
        height: h,
        frameRate: fps,
        quality: new Quality({ bitrate: bitrate(format, "high", w, h, fps) }),
      }).catch(() => false),
    ),
  );
  const webm = !sound || (await filmSound(false)) !== null;
  return all.filter((format, i) => usable[i] && (webm || FORMATS[format].mp4));
}

/** The one kind of film that players and editors know with a see-through background. */
export const CLEAR_FORMAT: VideoFormat = "webm-vp9";

/** What the sound of a film becomes in this format. */
export const soundIn = (format: VideoFormat) => filmSound(FORMATS[format].mp4);

type VideoRequest = ExportRequest & {
  format: VideoFormat;
  quality: ExportQuality;
  /** Bits a second, instead of what the quality would take. */
  bitrate?: number;
  /** Without the background, and see-through where nothing is. Only in `CLEAR_FORMAT`. */
  transparent?: boolean;
};

export const exportVideo = (request: VideoRequest): Promise<Blob> =>
  inMemory((out) => writeVideo(request, out));

/** Writes the film to `out` while it is made and returns its MIME type. */
export async function writeVideo(request: VideoRequest, out: FileOut): Promise<string> {
  try {
    return await exportWith(request, out, false);
  } catch (error) {
    if (!(error instanceof EncoderChanged)) throw error;
    await out.restart();
    // Slower, but nothing that happens to the graphics chip can stop this one.
    return exportWith(request, out, true);
  }
}

/**
 * The most sound packets a second: AAC has 47 and Opus 50. The room for their list is kept free at
 * the start of the file, so that it can be played while it is still being fetched.
 */
const SOUND_PACKETS = 52;

async function exportWith(request: VideoRequest, out: FileOut, software: boolean): Promise<string> {
  const file = new Writer(out);
  const { format, quality } = request;
  const session = await openSession(request, true);
  const { width, height, fps, frames } = session;
  const spec = FORMATS[format];
  const clear = request.transparent === true;
  let output: Output | null = null;
  let sound: Awaited<ReturnType<typeof videoSound>> = null;
  try {
    if (clear && format !== CLEAR_FORMAT) {
      throw new ExportError("unsupported", "Only WebM with VP9 can be transparent.");
    }
    const rate = request.bitrate ?? bitrate(format, quality, width, height, fps);
    const encodable = await canEncodeVideo(spec.codec, {
      width,
      height,
      frameRate: fps,
      quality: new Quality({ bitrate: rate }),
    });
    if (!encodable) {
      throw new ExportError(
        "unsupported",
        `This device cannot encode ${format} at ${width} × ${height}, ${fps} fps. Choose another format or a smaller size.`,
      );
    }
    sound = await videoSound(request, spec.mp4, session.first / fps, frames / fps);
    // Players know uncompressed sound in a MOV; in an MP4 most do not.
    const mov = sound?.codec === "pcm-s16";
    output = new Output({
      format: mov
        ? new MovOutputFormat({ fastStart: false })
        : spec.mp4
          ? new Mp4OutputFormat({ fastStart: "reserve" })
          : new WebMOutputFormat(),
      target: new StreamTarget(file.stream() as WritableStream<StreamTargetChunk>, {
        chunked: true,
        chunkSize: 4 * 1024 ** 2,
      }),
    });
    const source = new EncodedVideoPacketSource(spec.codec);
    output.addVideoTrack(source, {
      frameRate: fps,
      maximumPacketCount: frames,
      ...(clear && { canBeTransparent: true }),
    });
    if (sound) {
      const most = Math.ceil((frames / fps + 2) * SOUND_PACKETS);
      output.addAudioTrack(sound.source, { maximumPacketCount: most });
    }
    await output.start();
    let shown = 0;
    await encodePictures({
      codec: spec.codec,
      mp4: spec.mp4,
      software,
      transparent: clear,
      quality: new Quality({ bitrate: rate }),
      fps,
      frames,
      check: session.check,
      async draw(n) {
        // Sound stays half a second ahead, so the muxer never has to hold much of either.
        await sound?.until((n + 1) / fps + 0.5);
        const time = (session.first + n) / fps;
        const pixels = await readFrame(
          session,
          request.compositionId,
          request.scale,
          time,
          clear,
          SCENE_SAMPLES[request.quality],
        );
        // After a failure some frames are drawn again; progress does not go back.
        if (n > shown) request.onProgress?.(n, frames);
        shown = Math.max(shown, n);
        await breathe(request);
        const planes = clear ? rgbaToI420A : rgbToI420;
        return new VideoSample(planes(pixels, width, height), {
          format: clear ? "I420A" : "I420",
          codedWidth: width,
          codedHeight: height,
          timestamp: n / fps,
          duration: 1 / fps,
          colorSpace: BT709,
        });
      },
      async write(packet, meta) {
        // The frames are converted here with BT.709, so the file says so whatever the encoder does.
        if (meta?.decoderConfig) meta.decoderConfig.colorSpace = { ...BT709 };
        await source.add(packet, meta);
      },
    });
    request.onProgress?.(frames, frames);
    session.check();
    await sound?.until(frames / fps);
    await output.finalize();
    return mov ? "video/quicktime" : spec.mp4 ? "video/mp4" : "video/webm";
  } catch (error) {
    if (output && output.state !== "finalized") await output.cancel().catch(() => {});
    // A full disk says so itself; the video writer would only say that it was stopped.
    if (file.failure) throw file.failure.error;
    if (error instanceof ExportError || error instanceof EncoderChanged) throw error;
    if (request.signal?.aborted) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new ExportError("failed", `The video could not be encoded: ${reason}`);
  } finally {
    sound?.close();
    session.close();
  }
}
