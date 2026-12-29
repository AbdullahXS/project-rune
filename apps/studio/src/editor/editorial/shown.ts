/** The document as it is drawn: parent pages, linked text and tables written out. */
import { type Composition, compose, onMeasuresChanged } from "@rune/compiler";
import { useCallback, useSyncExternalStore } from "react";
import { shownDoc } from "../../store/editor-store.ts";
import { useEditorStore } from "../store-context.tsx";
import { installMeasurer } from "./measurer.ts";

installMeasurer();

/** `select` must answer with something stored, not built, or the element draws forever. */
export function useShown<T>(select: (shown: Composition) => T): T {
  const store = useEditorStore();
  const subscribe = useCallback(
    (changed: () => void) => {
      const stop = [store.subscribe(changed), onMeasuresChanged(changed)];
      return () => {
        for (const end of stop) end();
      };
    },
    [store],
  );
  return useSyncExternalStore(subscribe, () => select(compose(shownDoc(store.getState()))));
}
