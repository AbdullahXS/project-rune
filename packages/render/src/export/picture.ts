import { writeJpeg } from "@rune/print";
import { Zip, ZipPassThrough } from "fflate";
import {
  ExportError,
  type ExportQuality,
  type ExportRequest,
  SCENE_SAMPLES,
  type TraceOptions,
} from "../types.ts";
import { openSession, readFrame, type Session, type Tracing, yieldToPage } from "./common.ts";
import { encodePng } from "./png.ts";
import { noise } from "./yuv.ts";

/** Premultiplied floats to 8-bit straight alpha, dithered like the preview. */
export function toBytes(pixels: Float32Array, width: number, transparent: boolean): Uint8Array {
  const out = new Uint8Array(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const a = Math.min(1, Math.max(0, pixels[i + 3] as number));
    const n = noise((i / 4) % width, Math.floor(i / 4 / width));
    for (let c = 0; c < 3; c++) {
      let v = pixels[i + c] as number;
      if (transparent) v = a > 1e-5 ? v / a : 0;
      out[i + c] = Math.min(1, Math.max(0, v)) * 255 + n;
    }
    out[i + 3] = transparent ? a * 255 + n : 255;
  }
  return out;
}

export type StillType = "png" | "jpeg" | "webp";

/** `quality` sets how finely 3D scenes are averaged; default `high`. */
type StillRequest = ExportRequest & {
  quality?: ExportQuality;
  /** Default PNG. */
  image?: StillType;
  /** 1 to 100, for JPEG and WebP. */
  imageQuality?: number;
  /** Follows light paths in 3D scenes: slower, and truer to light. */
  traced?: TraceOptions;
  /** What a ray-traced picture looks like so far. The receiver closes it. */
  onPreview?(picture: ImageBitmap): void;
};

const EXTENSION: Record<StillType, string> = { png: "png", jpeg: "jpg", webp: "webp" };

/** RGBA bytes of one frame. */
export async function frameRaster(
  session: Session,
  request: StillRequest,
  time: number,
  transparent: boolean,
  onProgress?: (share: number) => void,
) {
  const { traced, onPreview } = request;
  const tracing: Tracing | undefined = traced && {
    ...traced,
    ...(onProgress && { onProgress }),
    ...(onPreview && { onPreview }),
  };
  const pixels = await readFrame(
    session,
    request.compositionId,
    request.scale,
    time,
    transparent,
    SCENE_SAMPLES[request.quality ?? "high"],
    tracing,
  );
  const { width, height } = session;
  return { width, height, data: toBytes(pixels, width, transparent) };
}

export async function encodeWebp(
  { width, height, data }: { width: number; height: number; data: Uint8Array },
  quality: number,
): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new ExportError("failed", "This browser cannot draw the frame.");
  const bytes = new Uint8ClampedArray(data) as Uint8ClampedArray<ArrayBuffer>;
  context.putImageData(new ImageData(bytes, width, height), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: quality / 100 });
  if (blob.type !== "image/webp") {
    throw new ExportError("unsupported", "This browser cannot write WebP.");
  }
  return new Uint8Array(await blob.arrayBuffer());
}

async function frameBytes(
  session: Session,
  request: StillRequest,
  time: number,
  transparent: boolean,
  onShare?: (share: number) => void,
) {
  const type = request.image ?? "png";
  // JPEG has no see-through.
  const raster = await frameRaster(session, request, time, transparent && type !== "jpeg", onShare);
  if (type === "png") return encodePng(raster.data, raster.width, raster.height);
  const quality = request.imageQuality ?? 92;
  return type === "jpeg" ? writeJpeg(raster, { quality }) : encodeWebp(raster, quality);
}

export async function exportPicture(
  request: StillRequest & { time: number; transparent: boolean },
): Promise<Blob> {
  const session = await openSession(request, false);
  try {
    const bytes = await frameBytes(session, request, request.time, request.transparent, (share) =>
      request.onProgress?.(share, 1),
    );
    request.onProgress?.(1, 1);
    return new Blob([bytes as BlobPart], { type: `image/${request.image ?? "png"}` });
  } finally {
    session.close();
  }
}

/** Numbered pictures in one zip. They are already compressed, so the zip only stores. */
export async function exportSequence(
  request: StillRequest & { transparent: boolean },
): Promise<Blob> {
  const session = await openSession(request, false);
  try {
    const parts: Blob[] = [];
    let failure: Error | null = null;
    const zip = new Zip((error, data) => {
      if (error) failure = error;
      // A Blob can live on disk; a list of arrays stays in memory.
      else parts.push(new Blob([data as BlobPart]));
    });
    const digits = Math.max(5, String(session.frames).length);
    for (let n = 0; n < session.frames; n++) {
      session.check();
      const time = (session.first + n) / session.fps;
      const extension = EXTENSION[request.image ?? "png"];
      const file = new ZipPassThrough(`frame_${String(n).padStart(digits, "0")}.${extension}`);
      zip.add(file);
      const bytes = await frameBytes(session, request, time, request.transparent, (share) =>
        request.onProgress?.(n + share, session.frames),
      );
      file.push(bytes, true);
      if (failure) break;
      request.onProgress?.(n + 1, session.frames);
      await yieldToPage();
    }
    session.check();
    zip.end();
    if (failure) {
      throw new ExportError(
        "failed",
        `Could not write the zip file: ${(failure as Error).message}`,
      );
    }
    return new Blob(parts, { type: "application/zip" });
  } finally {
    session.close();
  }
}
