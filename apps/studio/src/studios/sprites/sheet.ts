import type { SheetJob, SheetReply } from "./sheet.worker.ts";

export type Made = Exclude<SheetReply, { error: string }>;

/** One sheet in a worker of its own, so that a newer one ends the older at once. */
export function makeAside(job: SheetJob, signal: AbortSignal): Promise<Made> {
  const worker = new Worker(new URL("./sheet.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Made>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), {
      once: true,
    });
    worker.onmessage = ({ data }: MessageEvent<SheetReply>) =>
      "error" in data ? reject(new Error(data.error)) : resolve(data);
    worker.onerror = () => reject(new Error("The sheet could not be made."));
    worker.postMessage(job);
  }).finally(() => worker.terminate());
}
