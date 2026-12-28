/** Which elements a request is about. Locked and hidden ones are never sent. */
import type { RuneDocument, RuneNode } from "@rune/document";
import { ancestors, topLevel, viewRootId } from "../editor/selection.ts";
import type { EditorState } from "../store/editor-store.ts";

export type Where = Pick<EditorState, "doc" | "selected" | "componentId" | "activePageId">;

const shut = (node: RuneNode) => Boolean(node.locked || node.hidden);

function within(doc: RuneDocument, id: string, out: RuneNode[]) {
  const node = doc.nodes[id];
  if (!node || shut(node)) return;
  out.push(node);
  for (const child of node.children) within(doc, child, out);
}

/** The selected elements with everything in them, in reading order; the whole page if none is. */
export function targets(where: Where): { nodes: RuneNode[]; tops: string[]; all: boolean } {
  const { doc } = where;
  const tops = topLevel(doc, where.selected).filter(
    (id) => !ancestors(doc, id).some((a) => doc.nodes[a] && shut(doc.nodes[a])),
  );
  const all = where.selected.length === 0;
  const nodes: RuneNode[] = [];
  for (const id of all ? [viewRootId(where)] : tops) within(doc, id, nodes);
  return { nodes, tops, all };
}

/** Short names for elements, so that an answer can only point at what was sent. */
export function shortNames(ids: readonly string[]) {
  const names = new Map(ids.map((id, i) => [id, `e${i + 1}`]));
  const back = new Map([...names].map(([id, name]) => [name, id]));
  return { of: (id: string) => names.get(id), id: (name: string) => back.get(name) };
}
