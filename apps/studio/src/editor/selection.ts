import type { RuneDocument, RuneNode, StyleSet } from "@rune/document";
import type { EditorState } from "../store/editor-store.ts";

/** Root node of what is on screen: the edited component, or the active page. */
export function viewRootId(s: Pick<EditorState, "doc" | "componentId" | "activePageId">): string {
  const component = s.componentId ? s.doc.components?.[s.componentId] : undefined;
  return component?.rootId ?? s.doc.pages[s.activePageId]?.rootId ?? "";
}

/** The artboard being edited, if the view is a fixed-size page. */
export function viewArtboard(s: Pick<EditorState, "doc" | "componentId" | "activePageId">) {
  return s.componentId ? undefined : s.doc.pages[s.activePageId]?.artboard;
}

export function ancestors(doc: RuneDocument, id: string): string[] {
  const out: string[] = [];
  let at = doc.nodes[id]?.parentId;
  while (at && out.length < 10_000) {
    out.push(at);
    at = doc.nodes[at]?.parentId;
  }
  return out;
}

/** Position of a node in reading order, as a path of child indexes. */
function path(doc: RuneDocument, id: string): number[] {
  const chain = [id, ...ancestors(doc, id)];
  const out: number[] = [];
  for (let i = chain.length - 2; i >= 0; i--) {
    out.push(doc.nodes[chain[i + 1]!]?.children.indexOf(chain[i]!) ?? 0);
  }
  return out;
}

/** Selected nodes that are not inside another selected node, in document order; never roots. */
export function topLevel(doc: RuneDocument, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids
    .filter((id) => {
      const node = doc.nodes[id];
      return node?.parentId != null && !ancestors(doc, id).some((a) => set.has(a));
    })
    .map((id) => [id, path(doc, id)] as const)
    .sort(([, a], [, b]) => {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] ?? -1) - (b[i] ?? -1);
        if (d !== 0) return d;
      }
      return 0;
    })
    .map(([id]) => id);
}

/** Absolutely positioned nodes are dragged by changing left/top; others reorder. */
export const isFree = (node: RuneNode | undefined, style?: StyleSet) =>
  (style ?? node?.style)?.base.position === "absolute";
