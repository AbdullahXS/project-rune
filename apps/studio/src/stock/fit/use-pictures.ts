/** Reads the previews of the found pictures: how each would fit the frame, and if it is known. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useEditorStore } from "../../editor/store-context.tsx";
import type { Previews } from "../online/previews.ts";
import type { Result } from "../online/types.ts";
import { type Earlier, earlierWork, usedIn } from "../used/used.ts";
import { frameSpec, type Target } from "./frame.ts";
import { type Fit, fitOf } from "./measure.ts";
import { read } from "./read.ts";

/** As many as are measured: what people look at, and small enough to read at once. */
export const MEASURED = 60;

export interface Seen {
  fit?: Fit | undefined;
  usedBefore?: string | undefined;
}

export const keyOf = (r: Result) => `${r.source}:${r.id}`;

export function usePictures(
  pictures: readonly Result[],
  target: Target | null,
  previews: Previews | null,
): ReadonlyMap<string, Seen> {
  const store = useEditorStore();
  // Measured once for the search: the design does not change while the panel is open.
  const spec = useMemo(() => (target ? frameSpec(store, target) : null), [store, target]);
  const [seen, setSeen] = useState<ReadonlyMap<string, Seen>>(new Map());
  const started = useRef(new Set<string>());
  const earlier = useRef<Promise<Earlier[]> | null>(null);
  const stop = useRef(new AbortController());

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search starts over
  useEffect(() => {
    stop.current = new AbortController();
    started.current = new Set();
    earlier.current = null;
    return () => stop.current.abort();
  }, [previews]);

  useEffect(() => {
    if (!previews) return;
    const signal = stop.current.signal;
    for (const result of pictures.slice(0, MEASURED)) {
      const key = keyOf(result);
      if (started.current.has(key)) continue;
      started.current.add(key);
      earlier.current ??= earlierWork(store.getState().doc.id, signal).catch(() => []);
      const known = earlier.current;
      void (async () => {
        const got = await previews(result)
          .then((blob) => read(blob, spec ?? undefined))
          .catch(() => null);
        const fit = got?.fit ?? (spec && result.size ? fitOf(spec, result.size, null) : undefined);
        const usedBefore = got?.hash
          ? usedIn(await known, { hash: got.hash, ratio: got.width / got.height })
          : undefined;
        if (signal.aborted) return;
        setSeen((now) => new Map(now).set(key, { fit, usedBefore }));
      })();
    }
  }, [pictures, previews, spec, store]);

  return seen;
}
