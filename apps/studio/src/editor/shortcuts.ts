import type { EditorStore, Tool } from "../store/editor-store.ts";
import { getBridge } from "./bridge.ts";
import {
  deleteNode,
  duplicateNode,
  group,
  moveAmongSiblings,
  nudge,
  reorderZ,
  selectFirstChild,
  selectParent,
  toggleHidden,
  toggleLocked,
  ungroup,
  type ZOrder,
} from "./commands.ts";
import { deleteFrames, duplicateFrames, moveFrames } from "./frames/frame-commands.ts";
import { placeArmedTool, startDrawing } from "./insert.ts";
import { viewRootId } from "./selection.ts";
import { copyStyle, pasteStyle } from "./style-clipboard.ts";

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
  | "moveDown"
  | "group"
  | "ungroup"
  | "selectAll"
  | "help"
  | "layoutGrid"
  | "copyStyle"
  | "pasteStyle"
  | `z-${ZOrder}`
  | `tool-${Tool}`
  | `nudge:${number}:${number}`;

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  h: "hand",
  t: "text",
  f: "frame",
  r: "rectangle",
  o: "ellipse",
  l: "line",
  i: "image",
  b: "button",
  d: "divider",
};

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Widgets that use letters and arrows themselves. */
function ownsKeys(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el?.closest?.(
      "[role='menu'], [role='listbox'], [role='tree'], [role='treegrid'], [role='dialog'], [role='radiogroup'], [role='toolbar'], .guide",
    ),
  );
}

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** Pure key to action mapping. Callers decide whether the focus target allows shortcuts. */
export function resolveShortcut(e: KeyLike): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && e.altKey) {
    if (key === "c") return "copyStyle";
    if (key === "v") return "pasteStyle";
  }
  if (mod && !e.altKey) {
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    if (key === "y") return "redo";
    if (key === "d" && !e.shiftKey) return "duplicate";
    if (key === "h" && e.shiftKey) return "toggleHidden";
    if (key === "l" && e.shiftKey) return "toggleLocked";
    if (key === "g") return e.shiftKey ? "ungroup" : "group";
    if (key === "a" && !e.shiftKey) return "selectAll";
    if (key === "]") return "z-forward";
    if (key === "[") return "z-backward";
    return null;
  }
  if (mod) return null;
  if (e.altKey) {
    if (e.shiftKey) return null;
    if (e.key === "ArrowUp") return "moveUp";
    if (e.key === "ArrowDown") return "moveDown";
    return null;
  }
  const arrow = ARROWS[e.key];
  if (arrow) {
    const step = e.shiftKey ? 10 : 1;
    return `nudge:${arrow[0] * step}:${arrow[1] * step}`;
  }
  if (e.key === "?") return "help";
  if (e.shiftKey && key === "g") return "layoutGrid";
  if (e.shiftKey) return null;
  if (e.key === "]") return "z-front";
  if (e.key === "[") return "z-back";
  const tool = TOOL_KEYS[key];
  if (tool) return `tool-${tool}`;
  if (e.key === "Escape") return "selectParent";
  if (e.key === "Enter") return "selectFirstChild";
  if (e.key === "Delete" || e.key === "Backspace") return "delete";
  return null;
}

/** Keys that act on selected frames. */
function frameKey(store: EditorStore, action: string): boolean {
  const { frames, selectFrames } = store.getState();
  const layout = getBridge(store)?.frames();
  if (action === "selectParent") {
    selectFrames([]);
    return true;
  }
  if (!layout) return false;
  if (action === "delete") deleteFrames(store, layout, frames);
  else if (action === "duplicate") duplicateFrames(store, layout, frames);
  else if (action.startsWith("nudge:")) {
    const [, dx = 0, dy = 0] = action.split(":").map(Number);
    const moved = new Map(
      frames.flatMap((f) => {
        const r = layout.get(f);
        return r ? [[f, { x: r.x + dx, y: r.y + dy }] as const] : [];
      }),
    );
    moveFrames(store, layout, moved, `frames:${frames.join()}`);
  } else return false;
  return true;
}

/** Shared by the app window and the canvas iframe document. Returns true when handled. */
export function handleEditorKey(store: EditorStore, e: KeyboardEvent): boolean {
  if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (!isTypingTarget(e.target)) {
      e.preventDefault();
      startDrawing(store);
      return true;
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.code === "Backslash") {
    store.getState().togglePanel("both");
    e.preventDefault();
    return true;
  }
  if (e.defaultPrevented || e.isComposing || isTypingTarget(e.target)) return false;
  const action = resolveShortcut(e);
  if (!action) return false;
  if (action === "selectFirstChild" && usesEnter(e.target)) return false;
  const s = store.getState();
  const id = s.selection;
  if (s.frames.length > 0 && !ownsKeys(e.target) && frameKey(store, action)) {
    e.preventDefault();
    return true;
  }
  if ((action.startsWith("tool-") || action.startsWith("nudge:")) && ownsKeys(e.target)) {
    return false;
  }
  if (action.startsWith("tool-")) {
    s.setTool(action.slice(5) as Tool);
    e.preventDefault();
    return true;
  }
  if (action.startsWith("nudge:")) {
    const [, dx, dy] = action.split(":").map(Number);
    if (!nudge(store, dx!, dy!)) return false;
    e.preventDefault();
    return true;
  }
  switch (action) {
    case "copyStyle":
      copyStyle(store);
      break;
    case "pasteStyle":
      pasteStyle(store);
      break;
    case "layoutGrid":
      s.toggleLayoutGrid();
      break;
    case "help":
      s.showShortcuts(true);
      break;
    case "undo":
      s.undo();
      break;
    case "redo":
      s.redo();
      break;
    case "selectParent":
      if (s.tool !== "select") s.setTool("select");
      else selectParent(store);
      break;
    case "selectAll": {
      const root = s.doc.nodes[viewRootId(s)];
      const node = id ? s.doc.nodes[id] : undefined;
      // Siblings of the selection, or everything on an artboard.
      const parent = node?.parentId ? s.doc.nodes[node.parentId] : undefined;
      const ids =
        parent && parent !== root
          ? parent.children
          : (root?.children ?? []).flatMap((c) =>
              s.doc.pages[s.activePageId]?.artboard ? (s.doc.nodes[c]?.children ?? []) : [c],
            );
      s.selectMany(ids);
      break;
    }
    case "selectFirstChild":
      // Enter places an armed insert tool; otherwise it steps into the selection.
      if (!placeArmedTool(store) && !selectFirstChild(store)) return false;
      break;
    default: {
      if (!id) return false;
      if (action === "delete") deleteNode(store, id);
      else if (action === "duplicate") duplicateNode(store, id);
      else if (action === "toggleHidden") toggleHidden(store, id);
      else if (action === "toggleLocked") toggleLocked(store, id);
      else if (action === "group") group(store);
      else if (action === "ungroup") ungroup(store);
      else if (action.startsWith("z-")) reorderZ(store, action.slice(2) as ZOrder);
      else moveAmongSiblings(store, id, action === "moveUp" ? -1 : 1);
    }
  }
  e.preventDefault();
  return true;
}
