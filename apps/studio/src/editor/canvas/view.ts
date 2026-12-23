/** What menus and keys may ask of the mounted canvas beyond the document: zoom and text editing. */
import type { EditorStore } from "../../store/editor-store.ts";
import type { GestureEnv } from "./gestures.ts";

export interface CanvasView {
  zoomIn(): void;
  zoomOut(): void;
  actual(): void;
  fit(): void;
  selection(): void;
  /** Starts typing in an element. False when it has no words. */
  editText(id: string): boolean;
  env(): GestureEnv | null;
  /** Shows a problem on the canvas. */
  report(message: string): void;
}

const views = new WeakMap<EditorStore, CanvasView>();
export const getView = (store: EditorStore) => views.get(store);
export function setView(store: EditorStore, view: CanvasView): () => void {
  views.set(store, view);
  return () => {
    if (views.get(store) === view) views.delete(store);
  };
}
