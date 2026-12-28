/**
 * Adding and removing large optional files: download or choose, check, keep; pause, go on, cancel.
 * What a file has to be is the caller's `check`. A file is only ever there completely.
 */
import type { DownloadStore, PartialFile, Wanted } from "./store.ts";

export type InstallState =
  | { at: "absent" }
  /** Begun and not running: `bytes` are there already. */
  | { at: "paused"; bytes: number; problem?: string }
  | { at: "loading"; bytes: number }
  | { at: "checking"; share: number }
  | { at: "ready" };

const ABSENT: InstallState = { at: "absent" };
const PAUSE = new DOMException("Paused", "AbortError");

export interface Check {
  /** Throws, in words for the person, when the file may not be used. */
  (
    file: PartialFile,
    options: { signal: AbortSignal; onProgress(share: number): void },
  ): Promise<unknown>;
}

export interface Installer {
  /** For `useSyncExternalStore`: the same object until something changes. */
  states(): ReadonlyMap<string, InstallState>;
  subscribe(listener: () => void): () => void;
  /** Looks at what is stored. */
  refresh(): Promise<void>;
  /** Begins, or goes on. `chosen` is for a page that cannot download. Never rejects: see the state. */
  add(file: Wanted, chosen?: Blob): Promise<boolean>;
  pause(sha256: string): void;
  /** Also gives up what is unfinished. */
  remove(sha256: string): Promise<void>;
  open(sha256: string): Promise<PartialFile | null>;
}

export function createInstaller(store: DownloadStore, check: Check): Installer {
  let states: ReadonlyMap<string, InstallState> = new Map();
  const listeners = new Set<() => void>();
  const running = new Map<string, { stop: AbortController; done: Promise<unknown> }>();
  const publish = (next: ReadonlyMap<string, InstallState>) => {
    states = next;
    for (const listener of listeners) listener();
  };
  const set = (sha256: string, state: InstallState) => {
    const next = new Map(states);
    if (state.at === "absent") next.delete(sha256);
    else next.set(sha256, state);
    publish(next);
  };

  const install = async (file: Wanted, chosen: Blob | undefined, signal: AbortSignal) => {
    const { sha256 } = file;
    const before = states.get(sha256);
    let bytes = before?.at === "paused" ? before.bytes : 0;
    let there = false;
    try {
      set(sha256, { at: "loading", bytes });
      const watch = {
        signal,
        onProgress(now: number) {
          bytes = now;
          if (!signal.aborted) set(sha256, { at: "loading", bytes });
        },
      };
      if (chosen && store.take) await store.take(chosen, file, watch);
      else if (store.fetch) await store.fetch(file, watch);
      else throw new Error("Choose the downloaded file.");
      there = true;
      set(sha256, { at: "checking", share: 0 });
      const found = await store.open(sha256);
      if (!found) throw new Error("The file is gone.");
      let said = 0;
      await check(found, {
        signal,
        onProgress(share) {
          if (share - said < 0.01 || signal.aborted) return;
          said = share;
          set(sha256, { at: "checking", share });
        },
      });
      signal.throwIfAborted();
      await store.keep(sha256);
      set(sha256, { at: "ready" });
      return true;
    } catch (error) {
      if (signal.aborted) {
        set(sha256, store.fetch ? { at: "paused", bytes } : ABSENT);
        return false;
      }
      // A complete file that fails the check would fail it again.
      if (there) await store.remove(sha256).catch(() => {});
      const left = (await store.list().catch(() => [])).find((f) => f.sha256 === sha256);
      const problem = (error as Error).message;
      set(sha256, { at: "paused", bytes: left?.bytes ?? 0, problem });
      return false;
    }
  };

  return {
    states: () => states,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async refresh() {
      const found = await store.list();
      const next = new Map([...states].filter(([sha256]) => running.has(sha256)));
      for (const { sha256, bytes, whole } of found) {
        if (whole) next.set(sha256, { at: "ready" });
        else if (!running.has(sha256) && !next.has(sha256))
          next.set(sha256, { at: "paused", bytes });
      }
      publish(next);
    },
    async add(file, chosen) {
      const { sha256 } = file;
      if (running.has(sha256) || states.get(sha256)?.at === "ready") return false;
      const stop = new AbortController();
      const done = install(file, chosen, stop.signal).finally(() => running.delete(sha256));
      running.set(sha256, { stop, done });
      return done;
    },
    pause: (sha256) => running.get(sha256)?.stop.abort(PAUSE),
    async remove(sha256) {
      const job = running.get(sha256);
      job?.stop.abort(PAUSE);
      await job?.done;
      await store.remove(sha256);
      set(sha256, ABSENT);
    },
    open: (sha256) => store.open(sha256),
  };
}
