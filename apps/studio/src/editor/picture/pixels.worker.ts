/// <reference lib="webworker" />
/** Decodes, corrects and encodes pictures away from the interface. */
import type { FromPixels, ToPixels } from "./pixel-protocol.ts";
import { adjustPixels } from "./pixels.ts";

const KEEP = 2;
const sources = new Map<string, ImageBitmap>();

async function sourceOf(sha: string, file: Blob): Promise<ImageBitmap> {
  const known = sources.get(sha);
  if (known) return known;
  const bitmap = await createImageBitmap(file);
  sources.set(sha, bitmap);
  for (const [key, old] of sources) {
    if (sources.size <= KEEP) break;
    old.close();
    sources.delete(key);
  }
  return bitmap;
}

async function render(job: ToPixels): Promise<FromPixels> {
  const bitmap = await sourceOf(job.sha, job.file);
  const k = Math.min(1, job.max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * k));
  const height = Math.max(1, Math.round(bitmap.height * k));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No 2d context");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  if (Object.keys(job.adjust).length > 0) {
    const pixels = context.getImageData(0, 0, width, height);
    adjustPixels(pixels.data, width, height, job.adjust);
    context.putImageData(pixels, 0, 0);
  }
  const blob = await canvas.convertToBlob({ type: job.mime, quality: job.quality });
  return { id: job.id, blob, width, height };
}

// One after the other: two large pictures at once could use up the memory.
let queue: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToPixels>) => {
  queue = queue.then(() =>
    render(data).then(
      (answer) => self.postMessage(answer),
      (error: unknown) =>
        self.postMessage({ id: data.id, error: String(error) } satisfies FromPixels),
    ),
  );
};
