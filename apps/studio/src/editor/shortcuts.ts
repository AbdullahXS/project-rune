import type { EditorStore } from "../store/editor-store.ts";

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return (
    el.isContentEditable ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  );
}

/** Shared by the app window and the canvas iframe document. Returns true when handled. */
export function handleEditorKey(store: EditorStore, e: KeyboardEvent): boolean {
  if (isTypingTarget(e.target)) return false;
  const s = store.getState();
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === "z") {
    if (e.shiftKey) s.redo();
    else s.undo();
  } else if (mod && key === "y") {
    s.redo();
  } else if (!mod && e.key === "Escape") {
    s.select(null);
  } else if (!mod && (e.key === "Delete" || e.key === "Backspace") && s.selection) {
    s.dispatch([{ type: "node.delete", params: { nodeId: s.selection } }], { label: "Delete" });
  } else {
    return false;
  }
  e.preventDefault();
  return true;
}
