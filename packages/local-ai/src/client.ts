/** The side of the interface: one worker, one job at a time, and nothing left behind. */
import { LocalAiError, REASONS } from "./errors.ts";
import { modelById } from "./models.ts";
import {
  type FromWorker,
  type JobName,
  type Jobs,
  modelFor,
  type Stage,
  type ToWorker,
} from "./protocol.ts";
import { filesOf, type ModelShelf } from "./shelf.ts";

export interface RunOptions {
  signal?: AbortSignal;
  onProgress?(stage: Stage, share: number): void;
  /** Never use the graphics chip. */
  cpu?: boolean;
}
export interface LocalAi {
  run<J extends JobName>(
    job: J,
    input: Jobs[J]["in"],
    options?: RunOptions,
  ): Promise<Jobs[J]["out"]>;
  /** Frees the model and its memory now. */
  release(): void;
}

export interface ClientOptions {
  worker(): Worker;
  shelf: ModelShelf;
  /** Milliseconds a model stays ready for the next job. */
  idle?: number;
}

export function createLocalAi({ worker: start, shelf, idle = 60_000 }: ClientOptions): LocalAi {
  let worker: Worker | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: ((error: LocalAiError) => void) | null = null;

  /** The runtime's memory never shrinks, so the whole worker goes. */
  const close = () => {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  };

  const send = async <J extends JobName>(
    job: J,
    input: Jobs[J]["in"],
    options: RunOptions,
  ): Promise<Jobs[J]["out"]> => {
    const { signal, onProgress } = options;
    const aborted = () => new LocalAiError("cancelled");
    if (signal?.aborted) throw aborted();
    const files = await filesOf(shelf, modelById(modelFor(job, input)).files);
    if (!files) throw new LocalAiError("missing");
    if (signal?.aborted) throw aborted();
    clearTimeout(timer);
    worker ??= start();
    const running = worker;
    const id = ++last;
    const cancel = () => stop?.(aborted());
    try {
      return await new Promise<Jobs[J]["out"]>((resolve, reject) => {
        stop = (error) => {
          close();
          reject(error);
        };
        signal?.addEventListener("abort", cancel, { once: true });
        running.onmessage = ({ data }: MessageEvent<FromWorker>) => {
          if (data.id !== id) return;
          if ("stage" in data) onProgress?.(data.stage, data.share);
          else if ("out" in data) resolve(data.out as Jobs[J]["out"]);
          else {
            const known = data.reason === "failed" || data.reason === "unsupported";
            // The runtime's own words help whoever reads the error log, not the person.
            const error = new LocalAiError(
              data.reason,
              known ? REASONS[data.reason] : data.reason === "nothing" ? data.detail : undefined,
            );
            error.cause = data.detail;
            // After a failure its memory is in no known state.
            if (data.reason !== "nothing") close();
            reject(error);
          }
        };
        running.onerror = (event) => {
          event.preventDefault();
          const out = /memory|allocat/i.test(event.message ?? "");
          close();
          reject(new LocalAiError(out ? "memory" : "failed"));
        };
        running.postMessage({
          id,
          job,
          input,
          files,
          cpu: options.cpu ?? false,
        } satisfies ToWorker);
      });
    } finally {
      stop = null;
      signal?.removeEventListener("abort", cancel);
      if (worker) timer = setTimeout(close, idle);
    }
  };

  return {
    run(job, input, options = {}) {
      // Two models at once could use up the memory.
      const mine = queue.then(() => send(job, input, options));
      queue = mine.catch(() => {});
      return mine;
    },
    release() {
      if (stop) stop(new LocalAiError("cancelled"));
      else close();
    },
  };
}
