/** Rune's one place for models on this computer. Nothing here talks to a network. */
import {
  createLocalAi,
  type JobName,
  type Jobs,
  LocalAiError,
  type ModelId,
  modelById,
  modelFor,
  REASONS,
} from "@rune/local-ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { shelf } from "./shelf.ts";

export const localAi = createLocalAi({
  worker: () => new Worker(new URL("./ai.worker.ts", import.meta.url), { type: "module" }),
  shelf: { get: async (file) => (await shelf()).get(file) },
});

export interface Working {
  /** What is going on, for people. */
  label: string;
  /** 0 to 1, or null while that cannot be known. */
  share: number | null;
}

/** Runs jobs for a panel: progress, cancel, and what to do when the model is missing. */
export function useJob() {
  const [working, setWorking] = useState<Working | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [needs, setNeeds] = useState<ModelId | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  /** One cancellable step of any kind; null when it failed or was cancelled. */
  const step = useCallback(
    async <T>(
      label: string,
      run: (
        signal: AbortSignal,
        tell: (share: number | null, label?: string) => void,
      ) => Promise<T>,
    ): Promise<T | null> => {
      stop.current?.abort();
      const mine = new AbortController();
      stop.current = mine;
      setProblem(null);
      setWorking({ label, share: null });
      try {
        return await run(mine.signal, (share, now = label) => {
          if (!mine.signal.aborted) setWorking({ label: now, share });
        });
      } catch (error) {
        if (!mine.signal.aborted) {
          setProblem(error instanceof LocalAiError ? error.message : REASONS.failed);
          if (!(error instanceof LocalAiError)) console.error(error);
        }
        return null;
      } finally {
        if (stop.current === mine) {
          stop.current = null;
          setWorking(null);
        }
      }
    },
    [],
  );

  /** Null when it failed, was cancelled, or lacks its model; then `needs` says which. */
  const run = useCallback(
    async <J extends JobName>(
      job: J,
      input: Jobs[J]["in"],
      label: string,
    ): Promise<Jobs[J]["out"] | null> => {
      const id = modelFor(job, input);
      if (!(await (await shelf()).has(modelById(id)))) {
        setNeeds(id);
        return null;
      }
      return step(label, (signal, tell) =>
        localAi.run(job, input, {
          signal,
          onProgress: (stage, share) =>
            stage === "loading" ? tell(null, "Opening the model") : tell(share),
        }),
      );
    },
    [step],
  );

  return {
    working,
    problem,
    setProblem,
    needs,
    /** Asks the person for a model. */
    ask: (id: ModelId) => setNeeds(id),
    /** The model is there now, or is not wanted. */
    settled: () => setNeeds(null),
    run,
    step,
    cancel: () => stop.current?.abort(),
  };
}
