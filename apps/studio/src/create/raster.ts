import type { RasterJob, RasterReply } from "./raster.worker.ts";

const start = () => new Worker(new URL("./raster.worker.ts", import.meta.url), { type: "module" });
let last = 0;

type Job = Omit<RasterJob, "id" | "mime"> & { mime?: RasterJob["mime"] };

function send(worker: Worker, job: Job, onProgress?: (share: number) => void): Promise<Blob> {
  const id = ++last;
  return new Promise((resolve, reject) => {
    const listen = ({ data }: MessageEvent<RasterReply>) => {
      if (data.id !== id) return;
      if ("progress" in data) return onProgress?.(data.progress);
      worker.removeEventListener("message", listen);
      if ("error" in data) reject(new Error(data.error));
      else resolve(data.blob);
    };
    worker.addEventListener("message", listen);
    worker.addEventListener("error", () => reject(new Error("The picture worker stopped")), {
      once: true,
    });
    worker.postMessage({ mime: "image/webp", ...job, id } satisfies RasterJob);
  });
}

/** One full-size picture in a worker of its own, so that cancelling ends the work at once. */
export async function paintFile(
  job: Job,
  signal?: AbortSignal,
  onProgress?: (share: number) => void,
): Promise<Blob> {
  signal?.throwIfAborted();
  const worker = start();
  const stopped = new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), {
      once: true,
    });
  });
  try {
    return await Promise.race([send(worker, job, onProgress), stopped]);
  } finally {
    worker.terminate();
  }
}

let previews: Worker | null = null;
const cache = new Map<string, Promise<string>>();

/** A small picture as a blob URL. Kept while the app runs, up to a few hundred. */
export function preview(job: Job): Promise<string> {
  const key = JSON.stringify(job);
  let made = cache.get(key);
  if (!made) {
    previews ??= start();
    made = send(previews, job).then((blob) => URL.createObjectURL(blob));
    made.catch(() => cache.delete(key));
    cache.set(key, made);
    if (cache.size > 400) {
      const [oldKey, old] = cache.entries().next().value as [string, Promise<string>];
      cache.delete(oldKey);
      void old.then((url) => URL.revokeObjectURL(url)).catch(() => {});
    }
  }
  return made;
}
