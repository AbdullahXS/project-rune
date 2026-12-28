/**
 * Small stand-ins for large footage. A decoder that jumps to a moment must decode everything since
 * the key frame before it, so what makes a stand-in quick is not only its size: it has a key frame
 * twice a second, where a camera's file has one every few seconds.
 *
 * Its times count from the second 0 of the original, so either can stand for the other. It holds
 * no sound; that always comes from the original, as does every export.
 */
import {
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  type StreamTargetChunk,
  type VideoCodec,
  VideoSample,
  VideoSampleSink,
  VideoSampleSource,
} from "mediabunny";
import { context2d, createCanvas } from "../canvas.ts";
import { rgbToI420 } from "../export/yuv.ts";
import { openInput, startOf } from "../media/open.ts";
import { retagger } from "./colour.ts";

/** Longest side of a stand-in. */
export const PROXY_SIDE = 1280;
/** Seconds between key frames. */
export const PROXY_KEYS = 0.5;
const CODECS: readonly VideoCodec[] = ["avc", "vp9", "av1"];

export class ProxyError extends Error {
  override name = "ProxyError";
}

/** Even sizes, as video wants them; never larger than the original. */
export function proxySize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, PROXY_SIDE / Math.max(width, height));
  const even = (v: number) => Math.max(2, 2 * Math.floor((v * k) / 2 + 1e-6));
  return { width: even(width), height: even(height) };
}

/** Whether any pixel lets something through; the last few steps may come from rounding. */
export function seesThrough(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) if ((rgba[i] as number) < 250) return true;
  return false;
}

export interface ProxyRequest {
  file: Blob;
  out: WritableStream<StreamTargetChunk>;
  signal?: AbortSignal;
  /** Share done, 0 to 1. */
  onProgress?(share: number): void;
}

/** Writes the stand-in to `out`. Frames are held one at a time, whatever the length. */
export async function makeProxy({ file, out, signal, onProgress }: ProxyRequest): Promise<void> {
  const input = openInput(file);
  let output: Output | null = null;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) {
      throw new ProxyError("This footage cannot be decoded on this device");
    }
    // The file only says that it may be: browsers' own recordings say so of opaque pictures too.
    const maybeClear = await track.canBeTransparent();
    const [origin, length, retag] = [
      await startOf(input),
      await input.computeDuration(),
      await retagger(track),
    ];
    const size = proxySize(await track.getDisplayWidth(), await track.getDisplayHeight());
    const { width, height } = size;
    const quality = new Quality({ bitrate: Math.round(Math.max(1e6, width * height * 6)) });
    let codec: VideoCodec | undefined;
    for (const c of CODECS) {
      if (!codec && (await canEncodeVideo(c, { width, height, quality }))) codec = c;
    }
    if (!codec) throw new ProxyError("This device cannot encode video");
    output = new Output({
      format: new Mp4OutputFormat(),
      target: new StreamTarget(out, { chunked: true }),
    });
    const source = new VideoSampleSource({
      codec,
      quality,
      keyFrameInterval: PROXY_KEYS,
      latencyMode: "quality",
    });
    output.addVideoTrack(source);
    await output.start();
    const canvas = createCanvas(width, height);
    const context = context2d(canvas);
    context.imageSmoothingQuality = "high";
    const floats = new Float32Array(width * height * 4);
    let told = 0;
    for await (const raw of new VideoSampleSink(track).samples()) {
      const sample = await retag(raw);
      const { timestamp, duration } = sample;
      const at = timestamp - origin;
      try {
        signal?.throwIfAborted();
        // Frames before second 0 are never shown, but for the one that reaches into it.
        if (at + duration <= 0) continue;
        if (maybeClear) context.clearRect(0, 0, width, height);
        sample.draw(context, 0, 0, width, height);
      } finally {
        sample.close();
      }
      const { data } = context.getImageData(0, 0, width, height);
      if (maybeClear && seesThrough(data)) {
        throw new ProxyError("Footage with transparency is always shown as it is");
      }
      for (let i = 0; i < data.length; i++) floats[i] = (data[i] as number) / 255;
      const small = new VideoSample(rgbToI420(floats, width, height), {
        format: "I420",
        codedWidth: width,
        codedHeight: height,
        timestamp: Math.max(0, at),
        duration: at < 0 ? duration + at : duration,
        colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
      });
      await source.add(small);
      small.close();
      const share = Math.min(1, at / Math.max(1e-6, length - origin));
      if (share - told >= 0.01) {
        told = share;
        onProgress?.(share);
      }
    }
    signal?.throwIfAborted();
    await output.finalize();
  } catch (error) {
    if (output && output.state !== "finalized") await output.cancel().catch(() => {});
    else if (!output) await out.abort(error).catch(() => {});
    throw error;
  } finally {
    input.dispose();
  }
}
