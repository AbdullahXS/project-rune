/** Where a comment belongs, and going there. */
import type { RuneDocument } from "@rune/document";
import { getView } from "../editor/canvas/view.ts";
import { nodeLabel } from "../editor/node-meta.tsx";
import type { EditorStore } from "../store/editor-store.ts";

export interface Place {
  page_id: string | null;
  node_id: string | null;
}

/** The one element that is selected, else the page; in a film the whole project. */
export function placeNow(s: ReturnType<EditorStore["getState"]>): Place {
  if (s.compositionId || s.componentId) return { page_id: null, node_id: null };
  const id = s.selected.length === 1 ? s.selected[0] : undefined;
  return {
    page_id: s.activePageId,
    node_id: id && s.doc.nodes[id]?.parentId ? id : null,
  };
}

/** In words; what is gone is not named. */
export function placeName(doc: RuneDocument, place: Place): string {
  const page = place.page_id ? doc.pages[place.page_id] : undefined;
  const node = place.node_id ? doc.nodes[place.node_id] : undefined;
  if (node) return nodeLabel(node, "guided");
  if (place.node_id) return page ? `${page.name}, deleted element` : "Deleted element";
  if (page) return page.name;
  return place.page_id ? "Deleted page" : "Project";
}

export function goTo(store: EditorStore, place: Place): void {
  const s = store.getState();
  const page = place.page_id;
  if (!page || !s.doc.pages[page]) return;
  if (s.compositionId) s.openComposition(null);
  if (s.componentId) s.editComponent(null);
  if (store.getState().activePageId !== page) s.setActivePage(page);
  const node = place.node_id;
  if (!node || !s.doc.nodes[node]) return;
  s.select(node);
  // The page may still have to be drawn.
  requestAnimationFrame(() => getView(store)?.selection());
}
