/// <reference lib="webworker" />
/** Decodes, corrects and encodes pictures away from the interface. */

import { cutOut } from "@rune/local-ai/matte";
import { pack } from "../../platform/web-canvas.ts";
import { isWideFile } from "../../raw/wide.ts";
import type { FromPixels, ToPixels } from "./pixel-protocol.ts";
import { adjustPixels } from "./pixels.ts";

const KEEP = 2;
interface Source {
  bitmap: ImageBitmap;
  colorSpace: PredefinedColorSpace;
}
const sources = new Map<string, Source>();

async function sourceOf(sha: string, file: Blob): Promise<Source> {
  const known = sources.get(sha);
  if (known) return known;
  const made: Source = {
    bitmap: await createImageBitmap(file),
    colorSpace: (await isWideFile(file)) ? "display-p3" : "srgb",
  };
  sources.set(sha, made);
  for (const [key, old] of sources) {
    if (sources.size <= KEEP) break;
    old.bitmap.close();
    sources.delete(key);
  }
  return made;
}

/** The picture cut out by its mask, kept while other corrections are tried on it. */
let cut: { key: string; pixels: ImageData } | null = null;

async function cutPixels(
  job: ToPixels,
  mask: NonNullable<ToPixels["mask"]>,
  context: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
): Promise<ImageData> {
  const key = [job.sha, mask.sha, width, height].join();
  if (cut?.key !== key) {
    const pixels = context.getImageData(0, 0, width, height);
    const layer = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!layer) throw new Error("No 2d context");
    layer.imageSmoothingQuality = "high";
    layer.drawImage((await sourceOf(mask.sha, mask.file)).bitmap, 0, 0, width, height);
    const grey = layer.getImageData(0, 0, width, height).data;
    const data = new Uint8ClampedArray(width * height);
    for (let i = 0; i < data.length; i++) data[i] = grey[i * 4] as number;
    cutOut(
      { width, height, data: pixels.data as Uint8ClampedArray<ArrayBuffer> },
      { width, height, data },
    );
    cut = { key, pixels };
  }
  return new ImageData(new Uint8ClampedArray(cut.pixels.data), width, height, {
    colorSpace: cut.pixels.colorSpace,
  });
}

async function render(job: ToPixels): Promise<FromPixels> {
  const { bitmap, colorSpace } = await sourceOf(job.sha, job.file);
  const k = Math.min(1, job.max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * k));
  const height = Math.max(1, Math.round(bitmap.height * k));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace });
  if (!context) throw new Error("No 2d context");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  if (Object.keys(job.adjust).length > 0) {
    const pixels = job.mask
      ? await cutPixels(job, job.mask, context, width, height)
      : context.getImageData(0, 0, width, height);
    adjustPixels(pixels.data, width, height, job.adjust);
    context.putImageData(pixels, 0, 0);
  }
  const blob = await pack(canvas, job.mime, job.quality, colorSpace);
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
