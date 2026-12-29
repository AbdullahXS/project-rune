import type { Made, MusicReply, SoundRequest } from "./music.worker.ts";

/** The last few pieces, so that what was just heard is not calculated again to be used. */
const KEPT = 4;
const kept = new Map<string, Made>();

/** One worker for each piece, so that stopping ends the work at once. */
export function makeSound(
  request: SoundRequest,
  options: { signal?: AbortSignal; onProgress?: (share: number) => void } = {},
): Promise<Made> {
  const { signal, onProgress } = options;
  const key = JSON.stringify(request);
  const known = kept.get(key);
  if (known) return Promise.resolve(known);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const worker = new Worker(new URL("./music.worker.ts", import.meta.url), { type: "module" });
    const end = () => {
      worker.terminate();
      signal?.removeEventListener("abort", stop);
    };
    const stop = () => {
      end();
      reject(new DOMException("Stopped", "AbortError"));
    };
    signal?.addEventListener("abort", stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<MusicReply>) => {
      if ("progress" in data) return onProgress?.(data.progress);
      end();
      if ("error" in data) return reject(new Error(data.error));
      kept.set(key, data);
      if (kept.size > KEPT) kept.delete(kept.keys().next().value as string);
      resolve(data);
    };
    worker.onerror = () => {
      end();
      reject(new Error("The music worker stopped"));
    };
    worker.postMessage(request);
  });
}
