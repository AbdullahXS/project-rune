import {
  BufferTarget,
  canEncodeVideo,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  Quality,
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
import { openSession, readFrame, yieldToPage } from "./common.ts";
import { EncoderChanged, encodePictures } from "./pictures.ts";
import { videoSound } from "./sound.ts";
import { rgbToI420 } from "./yuv.ts";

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

/** What this device can encode at this size. Odd sizes are tried as the export makes them: even. */
export async function videoFormats(
  width: number,
  height: number,
  fps: number,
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
  return all.filter((_, i) => usable[i]);
}

type VideoRequest = ExportRequest & {
  format: VideoFormat;
  quality: ExportQuality;
  /** Bits a second, instead of what the quality would take. */
  bitrate?: number;
};

export async function exportVideo(request: VideoRequest): Promise<Blob> {
  try {
    return await exportWith(request, false);
  } catch (error) {
    if (!(error instanceof EncoderChanged)) throw error;
    // Slower, but nothing that happens to the graphics chip can stop this one.
    return exportWith(request, true);
  }
}

async function exportWith(request: VideoRequest, software: boolean): Promise<Blob> {
  const { format, quality } = request;
  const session = await openSession(request, true);
  const { width, height, fps, frames } = session;
  const spec = FORMATS[format];
  let output: Output | null = null;
  let sound: Awaited<ReturnType<typeof videoSound>> = null;
  try {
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
    const target = new BufferTarget();
    output = new Output({
      format: spec.mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
      target,
    });
    const source = new EncodedVideoPacketSource(spec.codec);
    output.addVideoTrack(source, { frameRate: fps });
    sound = await videoSound(request, spec.mp4, session.first / fps, frames / fps);
    if (sound) output.addAudioTrack(sound.source);
    await output.start();
    let shown = 0;
    await encodePictures({
      codec: spec.codec,
      mp4: spec.mp4,
      software,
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
          false,
          SCENE_SAMPLES[request.quality],
        );
        // After a failure some frames are drawn again; progress does not go back.
        if (n > shown) request.onProgress?.(n, frames);
        shown = Math.max(shown, n);
        await yieldToPage();
        return new VideoSample(rgbToI420(pixels, width, height), {
          format: "I420",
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
    const type = spec.mp4 ? "video/mp4" : "video/webm";
    return new Blob([target.buffer as ArrayBuffer], { type });
  } catch (error) {
    if (output && output.state !== "finalized") await output.cancel().catch(() => {});
    if (error instanceof ExportError || error instanceof EncoderChanged) throw error;
    if (request.signal?.aborted) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new ExportError("failed", `The video could not be encoded: ${reason}`);
  } finally {
    sound?.close();
    session.close();
  }
}
