/** Moving pictures without a video player: GIF, animated PNG and animated WebP. */
import {
  ApngWriter,
  type Dither,
  GifWriter,
  Histogram,
  indexPixels,
  writeAnimatedWebp,
} from "@rune/print";
import { ExportError, type ExportRequest } from "../types.ts";
import { openSession, yieldToPage } from "./common.ts";
import { encodeWebp, frameRaster } from "./picture.ts";

export type AnimationType = "gif" | "apng" | "webp";

/** Longer than this is a job for video. It also bounds what is held in memory. */
export const MAX_ANIMATION_FRAMES = 1800;
const MAX_PIXELS = 4096 * 4096;
/** Frames the GIF palette is taken from, spread over the whole film. */
const SAMPLED = 24;

export type AnimationRequest = ExportRequest & {
  type: AnimationType;
  transparent: boolean;
  /** GIF only. */
  colours?: number;
  dither?: Dither;
  /** WebP only, 1 to 100. */
  imageQuality?: number;
};

const TYPE: Record<AnimationType, string> = {
  gif: "image/gif",
  apng: "image/png",
  webp: "image/webp",
};

export async function exportAnimation(request: AnimationRequest): Promise<Blob> {
  const { type, transparent } = request;
  const session = await openSession(request, false);
  try {
    const { width, height, fps, frames } = session;
    if (frames > MAX_ANIMATION_FRAMES || width * height > MAX_PIXELS) {
      throw new ExportError(
        "too-large",
        `An animated picture can have ${MAX_ANIMATION_FRAMES} frames of at most 4096 × 4096. Shorten the range, lower the frame rate or choose a smaller size.`,
      );
    }
    const frame = async (n: number) => {
      session.check();
      await yieldToPage();
      return frameRaster(session, request, (session.first + n) / fps, transparent);
    };
    // Whole milliseconds that add up to the true length.
    const delay = (n: number) => Math.round(((n + 1) * 1000) / fps) - Math.round((n * 1000) / fps);
    let bytes: Uint8Array;

    if (type === "gif") {
      const seen = new Histogram();
      const step = Math.max(1, Math.ceil(frames / SAMPLED));
      for (let n = 0; n < frames; n += step) seen.add(await frame(n));
      // A frame that was not sampled may still turn see-through.
      if (transparent) seen.transparent = true;
      const palette = seen.palette(request.colours ?? 256);
      const gif = new GifWriter(width, height, palette);
      for (let n = 0; n < frames; n++) {
        gif.add(indexPixels(await frame(n), palette, request.dither ?? "ordered"), delay(n));
        request.onProgress?.(n + 1, frames);
      }
      bytes = gif.finish();
    } else if (type === "apng") {
      const png = new ApngWriter(width, height);
      for (let n = 0; n < frames; n++) {
        png.add({ raster: await frame(n), delay: delay(n) });
        request.onProgress?.(n + 1, frames);
      }
      bytes = png.finish();
    } else {
      const stills = [];
      for (let n = 0; n < frames; n++) {
        const file = await encodeWebp(await frame(n), request.imageQuality ?? 90);
        stills.push({ file, delay: delay(n) });
        request.onProgress?.(n + 1, frames);
      }
      bytes = writeAnimatedWebp(width, height, stills);
    }
    session.check();
    return new Blob([bytes as BlobPart], { type: TYPE[type] });
  } finally {
    session.close();
  }
}
