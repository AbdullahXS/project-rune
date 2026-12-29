import { useEffect, useRef, useState } from "react";

/**
 * What is being changed is ahead of what the worker has drawn. News from the worker ends the draft
 * only when it brings the newest change: older news would take back what was typed since.
 */
export function useDraft<T>(about: string, value: T | undefined) {
  const [draft, setDraft] = useState<{ about: string; value: T } | null>(null);
  const turn = useRef(0);
  const busy = useRef(false);
  const mine = draft?.about === about ? draft.value : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only news may end the draft
  useEffect(() => {
    if (!busy.current || JSON.stringify(value) === JSON.stringify(mine)) setDraft(null);
  }, [value]);
  const change = async (next: T, work: () => Promise<unknown>): Promise<void> => {
    const at = ++turn.current;
    busy.current = true;
    setDraft({ about, value: next });
    try {
      await work();
    } catch (error) {
      // What could not be drawn is not shown as if it were.
      if (at === turn.current) setDraft(null);
      throw error;
    } finally {
      if (at === turn.current) busy.current = false;
    }
  };
  return { now: mine ?? value, change };
}
