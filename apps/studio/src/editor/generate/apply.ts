import type { NewFrame } from "@rune/engine/frames";
import type { EditorStore } from "../../store/editor-store.ts";

/** Adds a proposed frame as one undo step and selects it. */
export function addedFrame(store: EditorStore, made: NewFrame, label: string): boolean {
  const state = store.getState();
  if (!state.dispatch(made.operations, { label }).ok) return false;
  if (store.getState().doc.pages[made.pageId]) {
    store.getState().setCanvasView("all");
    store.getState().selectFrames([made.pageId]);
  }
  return true;
}
