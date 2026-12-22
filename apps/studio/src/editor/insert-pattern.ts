import type { RuneDocument } from "@rune/document";
import { getPattern } from "@rune/patterns";
import type { EditorStore } from "../store/editor-store.ts";

/**
 * Where a new section goes: right after the top-level section that contains the selection,
 * otherwise at the end of the page.
 */
export function sectionInsertIndex(
  doc: RuneDocument,
  rootId: string,
  selection: string | null,
): number | undefined {
  let id = selection;
  while (id) {
    const node = doc.nodes[id];
    if (!node) return undefined;
    if (node.parentId === rootId) {
      const index = doc.nodes[rootId]?.children.indexOf(id) ?? -1;
      return index >= 0 ? index + 1 : undefined;
    }
    id = node.parentId;
  }
  return undefined;
}

/** Inserts a library pattern as one undoable step and selects the new section. */
export function insertPattern(store: EditorStore, patternId: string) {
  const s = store.getState();
  const rootId = s.doc.pages[s.activePageId]?.rootId;
  const pattern = getPattern(patternId);
  if (!rootId || !pattern) return { ok: false as const, message: "Unknown section" };
  const index = sectionInsertIndex(s.doc, rootId, s.selection);
  const before = new Set(s.doc.nodes[rootId]?.children ?? []);
  const r = s.dispatch(
    [
      {
        type: "node.insert",
        params: {
          parentId: rootId,
          ...(index === undefined ? {} : { index }),
          node: pattern.build({ dna: s.doc.dna }),
        },
      },
    ],
    { label: `Insert ${pattern.name}` },
  );
  if (!r.ok) return { ok: false as const, message: r.error.message };
  const after = store.getState().doc.nodes[rootId]?.children ?? [];
  const added = after.find((id) => !before.has(id));
  if (added) store.getState().select(added);
  return { ok: true as const };
}
