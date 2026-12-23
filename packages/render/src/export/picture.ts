import { Zip, ZipPassThrough } from "fflate";
import { ExportError, type ExportQuality, type ExportRequest, SCENE_SAMPLES } from "../types.ts";
import { openSession, readFrame, type Session, yieldToPage } from "./common.ts";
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

/** `quality` sets how finely 3D scenes are averaged; default `high`. */
type StillRequest = ExportRequest & { quality?: ExportQuality };

async function frameBytes(
  session: Session,
  request: StillRequest,
  time: number,
  transparent: boolean,
) {
  const pixels = await readFrame(
    session,
    request.compositionId,
    request.scale,
    time,
    transparent,
    SCENE_SAMPLES[request.quality ?? "high"],
  );
  return encodePng(toBytes(pixels, session.width, transparent), session.width, session.height);
}

export async function exportPicture(
  request: StillRequest & { time: number; transparent: boolean },
): Promise<Blob> {
  const session = await openSession(request, false);
  try {
    const png = await frameBytes(session, request, request.time, request.transparent);
    request.onProgress?.(1, 1);
    return new Blob([png as BlobPart], { type: "image/png" });
  } finally {
    session.close();
  }
}

/** Numbered PNG files in one zip. PNG is already compressed, so the zip only stores. */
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
      const file = new ZipPassThrough(`frame_${String(n).padStart(digits, "0")}.png`);
      zip.add(file);
      file.push(await frameBytes(session, request, time, request.transparent), true);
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
