import type { Composition, RuneDocument } from "@rune/document";
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { withScenes } from "./scene/bind.ts";
import type { Session } from "./session.ts";
import type { ViewActions, ViewState } from "./view-store.ts";

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("SessionContext is missing");
  return s;
}

export function useView<T>(selector: (s: ViewState & ViewActions) => T): T {
  return useStore(useSession().view, selector);
}

/** The document as shown: a drag in progress over the saved one. */
export function useShownDoc(): RuneDocument {
  const draft = useView((s) => s.draft);
  const doc = useEditor((s) => s.doc);
  return draft ?? doc;
}

export function useComposition(): { doc: RuneDocument; comp: Composition } {
  const doc = useShownDoc();
  const id = useView((s) => s.compositionId);
  return { doc, comp: withScenes(doc, doc.compositions?.[id] as Composition) };
}

/** The time, held still while playing so that panels do not redraw with every frame. */
export const useStillTime = () => useView((s) => (s.playing ? s.playStart : s.time));

export { useEditor, useEditorStore };
