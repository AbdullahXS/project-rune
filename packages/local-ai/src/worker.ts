/// <reference lib="webworker" />
/** The worker: started with the first job, and closing it frees all the memory it took. */

import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import * as ort from "onnxruntime-web/webgpu";
import { reasonOf } from "./errors.ts";
import { Workshop } from "./jobs.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";

ort.env.wasm.wasmPaths = { wasm };

const shop = new Workshop({
  ort: async () => ort,
  threads: self.crossOriginIsolated ? Math.min(4, Math.ceil(navigator.hardwareConcurrency / 2)) : 1,
});

const say = (message: FromWorker, move: Transferable[] = []) => self.postMessage(message, move);

/** Pixels are handed over, not copied. */
function buffers(out: object): Transferable[] {
  const found = new Set<Transferable>();
  const visit = (value: unknown) => {
    if (ArrayBuffer.isView(value)) found.add(value.buffer as ArrayBuffer);
    else if (value && typeof value === "object") for (const v of Object.values(value)) visit(v);
  };
  visit(out);
  return [...found];
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const { id, job, input, files, cpu } = data;
  try {
    const out = await shop.run(job, input, files, cpu, (stage, share) => say({ id, stage, share }));
    say({ id, out }, buffers(out));
  } catch (error) {
    say({
      id,
      reason: reasonOf(error),
      detail: error instanceof Error ? error.message : String(error),
    });
  }
};
