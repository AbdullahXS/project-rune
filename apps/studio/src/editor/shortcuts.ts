import type { EditorStore } from "../store/editor-store.ts";
import {
  deleteNode,
  duplicateNode,
  moveAmongSiblings,
  selectFirstChild,
  selectParent,
  toggleHidden,
  toggleLocked,
} from "./commands.ts";

const EDITABLE = "[contenteditable]:not([contenteditable='false'])";

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return (
    el.isContentEditable === true ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    // jsdom does not implement isContentEditable; also covers children of an editable element.
    (typeof el.closest === "function" && el.closest(EDITABLE) !== null)
  );
}

/** Elements that use Enter themselves (outside the canvas frame). */
function usesEnter(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.ownerDocument?.documentElement?.dataset?.runeShell === "1") return false;
  return el.closest("button, a[href], summary, [role='button'], [role='menuitem']") !== null;
}

export type ShortcutAction =
  | "undo"
  | "redo"
  | "selectParent"
  | "selectFirstChild"
  | "delete"
  | "duplicate"
  | "toggleHidden"
  | "toggleLocked"
  | "moveUp"
  | "moveDown";

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** Pure key to action mapping. Callers decide whether the focus target allows shortcuts. */
export function resolveShortcut(e: KeyLike): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && !e.altKey) {
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    if (key === "y") return "redo";
    if (key === "d" && !e.shiftKey) return "duplicate";
    if (key === "h" && e.shiftKey) return "toggleHidden";
    if (key === "l" && e.shiftKey) return "toggleLocked";
    return null;
  }
  if (mod) return null;
  if (e.altKey) {
    if (e.shiftKey) return null;
    if (e.key === "ArrowUp") return "moveUp";
    if (e.key === "ArrowDown") return "moveDown";
    return null;
  }
  if (e.shiftKey) return null;
  if (e.key === "Escape") return "selectParent";
  if (e.key === "Enter") return "selectFirstChild";
  if (e.key === "Delete" || e.key === "Backspace") return "delete";
  return null;
}

/** Shared by the app window and the canvas iframe document. Returns true when handled. */
export function handleEditorKey(store: EditorStore, e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing || isTypingTarget(e.target)) return false;
  const action = resolveShortcut(e);
  if (!action) return false;
  if (action === "selectFirstChild" && usesEnter(e.target)) return false;
  const s = store.getState();
  const id = s.selection;
  switch (action) {
    case "undo":
      s.undo();
      break;
    case "redo":
      s.redo();
      break;
    case "selectParent":
      selectParent(store);
      break;
    case "selectFirstChild":
      if (!selectFirstChild(store)) return false;
      break;
    default: {
      if (!id) return false;
      if (action === "delete") deleteNode(store, id);
      else if (action === "duplicate") duplicateNode(store, id);
      else if (action === "toggleHidden") toggleHidden(store, id);
      else if (action === "toggleLocked") toggleLocked(store, id);
      else moveAmongSiblings(store, id, action === "moveUp" ? -1 : 1);
    }
  }
  e.preventDefault();
  return true;
}
