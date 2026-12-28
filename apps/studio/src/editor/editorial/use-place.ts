/** Where things of the page are, read again after every change of the design. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditorStore } from "../store-context.tsx";
import { useShown } from "./shown.ts";

export function usePlace<T>(
  frame: Document | undefined,
  read: (frame: Document) => T,
  deps: readonly unknown[],
): T | null {
  const store = useEditorStore();
  const shown = useShown((s) => s);
  const [place, setPlace] = useState<T | null>(null);
  const latest = useRef(read);
  latest.current = read;
  const update = useRef(() => {});
  update.current = () => {
    const next = frame?.defaultView ? latest.current(frame) : null;
    setPlace((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `deps` are what `read` depends on
  useLayoutEffect(() => {
    update.current();
    // The styles of new elements are written after them.
    const raf = requestAnimationFrame(() => update.current());
    return () => cancelAnimationFrame(raf);
  }, [frame, shown, store, ...deps]);
  useEffect(() => {
    const fonts = frame?.fonts;
    const again = () => update.current();
    fonts?.addEventListener("loadingdone", again);
    return () => fonts?.removeEventListener("loadingdone", again);
  }, [frame]);
  return place;
}
