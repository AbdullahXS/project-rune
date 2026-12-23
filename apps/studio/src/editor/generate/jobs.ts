/** Runs design jobs in one shared worker, keeping the last answers so nothing is computed twice. */
import type { FromWorker, Job, Results, ToWorker } from "./protocol.ts";

interface Waiting {
  done(count: number): void;
  resolve(result: Results[Job["type"]]): void;
  reject(error: Error): void;
}

const KEEP = 12;
const kept = new Map<string, Results[Job["type"]]>();
const waiting = new Map<number, Waiting>();
let worker: Worker | null = null;
let last = 0;

function start(): Worker {
  const made = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  made.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    const job = waiting.get(data.id);
    if (!job) return;
    if ("done" in data) return job.done(data.done);
    waiting.delete(data.id);
    if ("result" in data) job.resolve(data.result);
    else job.reject(new Error(data.error));
  };
  made.onerror = () => {
    // A worker that failed to load or crashed is replaced on the next request.
    for (const job of waiting.values()) job.reject(new Error("The design worker stopped"));
    waiting.clear();
    made.terminate();
    worker = null;
  };
  return made;
}

/**
 * `key` must cover everything that can change the answer. Aborting stops the work and leaves the
 * promise unsettled: whoever aborted no longer wants it.
 */
export function runJob<T extends Job["type"]>(
  key: string,
  job: Extract<Job, { type: T }>,
  signal: AbortSignal,
  done: (count: number) => void = () => {},
): Promise<Results[T]> {
  const known = kept.get(key);
  if (known) return Promise.resolve(known as Results[T]);
  return new Promise((resolve, reject) => {
    if (signal.aborted) return;
    worker ??= start();
    const id = ++last;
    waiting.set(id, {
      done,
      reject,
      resolve: (result) => {
        kept.set(key, result);
        if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
        resolve(result as Results[T]);
      },
    });
    signal.addEventListener(
      "abort",
      () => {
        if (!waiting.delete(id)) return;
        worker?.postMessage({ id, cancel: true } satisfies ToWorker);
      },
      { once: true },
    );
    worker.postMessage({ id, job } satisfies ToWorker);
  });
}
