import type { EditorStore } from "../store/editor-store.ts";
import { firstChild, type MoveParams, selectableParent, siblingMove } from "./structure.ts";

/** User-level structure commands. Every document change goes through `dispatch` (document ops). */

const nodeOf = (store: EditorStore, id: string) => store.getState().doc.nodes[id];

export function duplicateNode(store: EditorStore, id: string): void {
  const s = store.getState();
  const node = s.doc.nodes[id];
  if (!node || node.parentId === null) return;
  const r = s.dispatch([{ type: "node.duplicate", params: { nodeId: id } }], {
    label: "Duplicate",
  });
  if (!r.ok) return;
  const after = store.getState().doc;
  const siblings = after.nodes[node.parentId]?.children ?? [];
  const copy = siblings[siblings.indexOf(id) + 1];
  if (copy) store.getState().select(copy);
}

export function deleteNode(store: EditorStore, id: string): void {
  const node = nodeOf(store, id);
  if (!node || node.parentId === null) return;
  store.getState().dispatch([{ type: "node.delete", params: { nodeId: id } }], { label: "Delete" });
}

export function toggleHidden(store: EditorStore, id: string): void {
  const node = nodeOf(store, id);
  if (!node) return;
  store
    .getState()
    .dispatch([{ type: "node.setHidden", params: { nodeId: id, hidden: !node.hidden } }], {
      label: node.hidden ? "Show" : "Hide",
    });
}

export function toggleLocked(store: EditorStore, id: string): void {
  const node = nodeOf(store, id);
  if (!node) return;
  store
    .getState()
    .dispatch([{ type: "node.setLocked", params: { nodeId: id, locked: !node.locked } }], {
      label: node.locked ? "Unlock" : "Lock",
    });
}

export function renameNode(store: EditorStore, id: string, name: string): void {
  const node = nodeOf(store, id);
  if (!node) return;
  const next = name.trim().slice(0, 120);
  if ((node.name ?? "") === next) return;
  store
    .getState()
    .dispatch([{ type: "node.rename", params: { nodeId: id, name: next === "" ? null : next } }], {
      label: "Rename",
    });
}

export function moveNode(store: EditorStore, params: MoveParams): boolean {
  const r = store.getState().dispatch([{ type: "node.move", params }], { label: "Move" });
  return r.ok;
}

export function moveAmongSiblings(store: EditorStore, id: string, dir: -1 | 1): void {
  const params = siblingMove(store.getState().doc, id, dir);
  if (params) moveNode(store, params);
}

export function selectParent(store: EditorStore): void {
  const { selection, doc } = store.getState();
  if (selection) store.getState().select(selectableParent(doc, selection));
}

export function selectFirstChild(store: EditorStore): boolean {
  const { selection, doc } = store.getState();
  const child = selection ? firstChild(doc, selection) : null;
  if (!child) return false;
  store.getState().select(child);
  return true;
}
