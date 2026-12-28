/** The room's own undo: one step for each gesture, until the photo is put back into the project. */
import type { Settings } from "@rune/raw";
import { useCallback, useState } from "react";

interface Steps {
  past: Settings[];
  now: Settings;
  future: Settings[];
  /** Where the gesture that is going on began. */
  from: Settings | null;
}

export function useSteps(start: Settings) {
  const [steps, setSteps] = useState<Steps>({ past: [], now: start, future: [], from: null });
  /** While a slider moves. `release` ends the gesture. */
  const drag = useCallback((change: Partial<Settings>) => {
    setSteps((s) => ({ ...s, from: s.from ?? s.now, now: { ...s.now, ...change } }));
  }, []);
  const release = useCallback(() => {
    setSteps((s) => {
      if (!s.from) return s;
      if (JSON.stringify(s.from) === JSON.stringify(s.now)) return { ...s, from: null };
      return { past: [...s.past.slice(-99), s.from], now: s.now, future: [], from: null };
    });
  }, []);
  const set = useCallback((next: Settings) => {
    setSteps((s) => ({
      past: [...s.past.slice(-99), s.from ?? s.now],
      now: next,
      future: [],
      from: null,
    }));
  }, []);
  const undo = useCallback(() => {
    setSteps((s) => {
      const last = s.past.at(-1);
      return last
        ? { past: s.past.slice(0, -1), now: last, future: [s.now, ...s.future], from: null }
        : s;
    });
  }, []);
  const redo = useCallback(() => {
    setSteps((s) => {
      const next = s.future[0];
      return next
        ? { past: [...s.past, s.now], now: next, future: s.future.slice(1), from: null }
        : s;
    });
  }, []);
  return {
    settings: steps.now,
    drag,
    release,
    set,
    undo,
    redo,
    canUndo: steps.past.length > 0,
    canRedo: steps.future.length > 0,
  };
}
