import { useEffect, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { runJob } from "./jobs.ts";
import type { Job, Results } from "./protocol.ts";

export interface JobState<T extends Job["type"]> {
  result: Results[T] | null;
  busy: boolean;
  /** Compositions finished so far. */
  done: number;
  failed: boolean;
  cancel(): void;
}

/**
 * The answer to `job`, computed again only when `key` changes. The job is cancelled when the key
 * changes first or whatever asked for it closes.
 */
export function useJob<T extends Job["type"]>(
  key: string | null,
  job: () => Extract<Job, { type: T }>,
): JobState<T> {
  const [state, setState] = useState<{
    key: string | null;
    result: Results[T] | null;
    done: number;
    failed: boolean;
    stopped: boolean;
  }>({ key: null, result: null, done: 0, failed: false, stopped: false });
  const make = useRef(job);
  make.current = job;
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (key === null) return;
    const control = new AbortController();
    abort.current = control;
    const fresh = { key, result: null, done: 0, failed: false, stopped: false };
    setState(fresh);
    // Typing should not start a job at every letter.
    const timer = setTimeout(() => {
      runJob<T>(key, make.current(), control.signal, (done) =>
        setState((s) => (s.key === key ? { ...s, done } : s)),
      ).then(
        (result) => !control.signal.aborted && setState({ ...fresh, result }),
        (error) => {
          reportError(error, "design engine");
          setState({ ...fresh, failed: true });
        },
      );
    }, 150);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [key]);
  const current = state.key === key;
  return {
    result: current ? state.result : null,
    busy: key !== null && (!current || (!state.result && !state.failed && !state.stopped)),
    done: current ? state.done : 0,
    failed: current && state.failed,
    cancel: () => {
      abort.current?.abort();
      setState((s) => ({ ...s, stopped: true }));
    },
  };
}
