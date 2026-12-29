import { create } from "zustand";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { StorageFullError } from "../../platform/types.ts";
import { loadEngine } from "../engine.ts";
import { asFull, type TargetFile } from "./file.ts";
import { giveWay, watchHands } from "./manners.ts";
import { make, type Order } from "./order.ts";

/**
 * Exports, one after another: two at once would only fight for the graphics chip. They belong to the
 * app and not to a window, so closing the dialog, the composition or the project leaves them alone.
 */

export type JobState = "waiting" | "working" | "done" | "failed";

export interface Job {
  id: number;
  order: Order;
  state: JobState;
  done: number;
  total: number;
  /** When the work began, by `performance.now()`. */
  since: number;
  /** Why it failed, in words a person can act on. */
  message?: string;
  /** What a ray-traced picture looks like so far. */
  picture?: ImageBitmap;
}

export const useExports = create<{ jobs: readonly Job[] }>(() => ({ jobs: [] }));

interface Running {
  file: TargetFile;
  control: AbortController;
}
const running = new Map<number, Running>();
let count = 0;
let busy = false;

export const exportsOpen = () =>
  useExports.getState().jobs.some((j) => j.state === "waiting" || j.state === "working");

const change = (id: number, to: Partial<Job>) =>
  useExports.setState(({ jobs }) => ({
    jobs: jobs.map((j) => (j.id === id ? { ...j, ...to } : j)),
  }));

const drop = (id: number) => {
  running.delete(id);
  useExports.setState(({ jobs }) => {
    jobs.find((j) => j.id === id)?.picture?.close();
    return { jobs: jobs.filter((j) => j.id !== id) };
  });
};

/** Puts an export at the end of the queue. `file` was chosen by the person beforehand. */
export function enqueue(order: Order, file: TargetFile): number {
  const id = ++count;
  running.set(id, { file, control: new AbortController() });
  const job: Job = { id, order, state: "waiting", done: 0, total: 1, since: 0 };
  // Those that are saved make room for the next; one that failed stays until it was seen.
  for (const { id: old, state } of useExports.getState().jobs) if (state === "done") drop(old);
  useExports.setState(({ jobs }) => ({ jobs: [...jobs, job] }));
  void work();
  return id;
}

/** Stops an export, or takes a finished one off the list. */
export function dismiss(id: number): void {
  const job = useExports.getState().jobs.find((j) => j.id === id);
  const run = running.get(id);
  if (!job) return;
  if (job.state === "working") {
    // The graphics chip may need a while to end what it was given; nobody waits for that.
    run?.control.abort();
  } else if (job.state === "waiting") void run?.file.discard().catch(() => {});
  drop(id);
}

/** Hands a saved file to the downloads again; undefined where the person chose the place. */
export const saveAgain = (id: number) => running.get(id)?.file.again;

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

/** What a person reads when an export stops. */
function explain(error: unknown): string {
  const known = asFull(error);
  if (known instanceof StorageFullError) return known.message;
  // The renderer's own refusals are already written for people.
  if (error instanceof Error && error.name === "ExportError") return error.message;
  return reportError(error, "composition export").message;
}

async function work(): Promise<void> {
  if (busy) return;
  busy = true;
  const calm = watchHands();
  // Files that a deleted layer no longer needs may still be in a film that waits.
  const release = getPlatform().blobs.holdForEditor();
  // Leaving now would lose the exports; the browser asks first.
  window.addEventListener("beforeunload", warn);
  try {
    for (;;) {
      const job = useExports.getState().jobs.find((j) => j.state === "waiting");
      const run = job && running.get(job.id);
      if (!job || !run) break;
      await one(job, run);
    }
  } finally {
    window.removeEventListener("beforeunload", warn);
    release();
    calm();
    busy = false;
  }
}

async function one({ id, order }: Job, { file, control }: Running): Promise<void> {
  const { signal } = control;
  change(id, { state: "working", since: performance.now() });
  try {
    const engine = await loadEngine();
    signal.throwIfAborted();
    const type = await make(engine, order, file, {
      signal,
      onProgress: (done, total) => {
        if (!signal.aborted) change(id, { done, total });
      },
      onPreview(picture) {
        const old = useExports.getState().jobs.find((j) => j.id === id);
        if (!old) return picture.close();
        change(id, { picture });
        old.picture?.close();
      },
      pause: giveWay,
    });
    signal.throwIfAborted();
    if (!(await file.finish(type))) return drop(id);
    change(id, { state: "done", done: 1, total: 1 });
  } catch (error) {
    await file.discard().catch(() => {});
    if (signal.aborted) return;
    running.delete(id);
    change(id, { state: "failed", message: explain(error) });
  }
}
