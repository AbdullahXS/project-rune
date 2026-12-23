import type { EditorStore } from "../store/editor-store.ts";
import type { Rect } from "./geometry/rect.ts";

/** A node's layout box inside its containing block, in CSS pixels (what `left`/`top` mean). */
export interface LayoutBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What commands may ask the mounted canvas about. Absent in unit tests and before mount. */
export interface CanvasBridge {
  /** Bounding box in page pixels. */
  rect(id: string): Rect | null;
  box(id: string): LayoutBox | null;
  /** What the browser computed for the element. Live: read it right away. */
  style(id: string): CSSStyleDeclaration | null;
  pageRect(): Rect;
  /** Centre of the visible part of the page, for keyboard insertion and paste. */
  viewCentre(): { x: number; y: number };
  /** Where every frame on the canvas sits. */
  frames(): ReadonlyMap<string, Rect>;
}

const bridges = new WeakMap<EditorStore, CanvasBridge>();

export const getBridge = (store: EditorStore) => bridges.get(store);
export function setBridge(store: EditorStore, bridge: CanvasBridge): () => void {
  bridges.set(store, bridge);
  return () => {
    if (bridges.get(store) === bridge) bridges.delete(store);
  };
}
