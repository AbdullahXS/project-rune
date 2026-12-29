/** Paints a texture and encodes it, away from the interface. Cancelled by ending the worker. */
import { type Grade, generator, gradePixels, paintSteps, type VectorRequest } from "@rune/generate";

import { pack } from "../platform/web-canvas.ts";

export interface RasterJob {
  id: number;
  generator: string;
  request: VectorRequest;
  width: number;
  height: number;
  mime: "image/webp" | "image/png";
  grade?: Grade;
  /** A picture to grade instead of painting one. The generator is then not used. */
  source?: Blob;
}
export type RasterReply =
  { id: number; progress: number } | { id: number; blob: Blob } | { id: number; error: string };

const post = (reply: RasterReply) => self.postMessage(reply);

self.onmessage = async ({ data: job }: MessageEvent<RasterJob>) => {
  try {
    const { pixels, width, height } = job.source ? await decode(job.source) : painted(job);
    if (job.grade) gradePixels(pixels, job.grade);
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")?.putImageData(new ImageData(pixels, width, height), 0, 0);
    post({ id: job.id, blob: await pack(canvas, job.mime, 0.92) });
  } catch (error) {
    post({ id: job.id, error: error instanceof Error ? error.message : "Could not paint" });
  }
};

async function decode(source: Blob) {
  const bitmap = await createImageBitmap(source);
  const { width, height } = bitmap;
  if (width * height > 40_000_000) throw new Error("The picture is too large");
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (!context) throw new Error("No drawing surface");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { pixels: context.getImageData(0, 0, width, height).data, width, height };
}

function painted(job: RasterJob) {
  const gen = generator(job.generator);
  if (gen?.kind !== "raster") throw new Error("Unknown texture");
  const steps = paintSteps(gen, job.request, job.width, job.height);
  let step = steps.next();
  let told = 0;
  while (!step.done) {
    if (step.value - told >= 0.02) {
      told = step.value;
      post({ id: job.id, progress: told * 0.9 });
    }
    step = steps.next();
  }
  const width = Math.min(4096, Math.max(1, Math.round(job.width)));
  return { pixels: step.value, width, height: step.value.length / 4 / width };
}
