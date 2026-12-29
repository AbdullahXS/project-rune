/** Pictures are read small, one at a time, in a worker where the browser has one. */
import { WORKERS_DRAW } from "../../platform/web-canvas.ts";
import { type Fit, type FrameSpec, fitOf } from "./measure.ts";
import { phash } from "./phash.ts";

export interface ReadJob {
  id: number;
  blob: Blob;
  frame?: FrameSpec | undefined;
}

export interface Read {
  id: number;
  width: number;
  height: number;
  fit?: Fit;
  hash: string | null;
}

export type ReadAnswer = Read | { id: number; failed: true };

const LONG = 128;

export async function readPicture({ id, blob, frame }: ReadJob): Promise<ReadAnswer> {
  try {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const k = Math.min(1, LONG / Math.max(width, height));
    const w = Math.max(1, Math.round(width * k));
    const h = Math.max(1, Math.round(height * k));
    const context = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("No 2d context");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const pixels = context.getImageData(0, 0, w, h);
    return {
      id,
      width,
      height,
      ...(frame && { fit: fitOf(frame, { width, height }, pixels) }),
      hash: phash(pixels),
    };
  } catch {
    return { id, failed: true };
  }
}

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, (answer: Read | null) => void>();

export function read(blob: Blob, frame?: FrameSpec): Promise<Read | null> {
  const job = { id: ++next, blob, frame };
  if (!WORKERS_DRAW) {
    return readPicture(job).then((a) => ("failed" in a ? null : a));
  }
  if (!worker) {
    worker = new Worker(new URL("./read.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<ReadAnswer>) => {
      waiting.get(e.data.id)?.("failed" in e.data ? null : e.data);
      waiting.delete(e.data.id);
    };
    worker.onerror = () => {
      for (const done of waiting.values()) done(null);
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return new Promise((done) => {
    waiting.set(job.id, done);
    worker!.postMessage(job);
  });
}
