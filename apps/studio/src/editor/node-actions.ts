import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ClipboardPaste,
  Component,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  Group,
  Lock,
  type LucideIcon,
  Pencil,
  PenTool,
  Scissors,
  Trash2,
  Ungroup,
  Unlink,
  Unlock,
} from "lucide-react";
import type { EditorStore } from "../store/editor-store.ts";
import { copySelection, cutSelection, paste, readClipboard } from "./clipboard.ts";
import {
  alignSelection,
  canGroup,
  createComponent,
  deleteNodes,
  detach,
  distributeSelection,
  duplicateNodes,
  group,
  reorderZ,
  targetsOf,
  toggleHidden,
  toggleLocked,
  ungroup,
} from "./commands.ts";
import { editorExtensions } from "./extensions.ts";
import { isFree } from "./selection.ts";

export interface NodeAction {
  id: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
  run(): void;
}

/** What the context menu offers for the current selection. Only actions that apply are listed. */
export function nodeActions(store: EditorStore): NodeAction[] {
  const { doc, selection, editComponent } = store.getState();
  const ids = targetsOf(store);
  const out: NodeAction[] = [];
  const add = (id: string, label: string, icon: LucideIcon, run: () => void, hint?: string) =>
    out.push({ id, label, icon, run, ...(hint && { hint }) });

  const node = selection ? doc.nodes[selection] : undefined;
  if (ids.length > 0) {
    add("cut", "Cut", Scissors, () => void cutSelection(store), "Ctrl+X");
    add("copy", "Copy", Copy, () => void copySelection(store), "Ctrl+C");
  }
  if (readClipboard()) add("paste", "Paste", ClipboardPaste, () => void paste(store), "Ctrl+V");
  if (!node || ids.length === 0) return out;

  if (
    ids.length === 1 &&
    editorExtensions.vectorEditor &&
    (node.type === "vector" || node.type === "icon") &&
    node.props.assetId
  ) {
    const { assetId } = node.props;
    add("edit-shape", "Edit shape", PenTool, () => store.getState().editVector(assetId));
  }

  add("duplicate", "Duplicate", CopyPlus, () => duplicateNodes(store, ids), "Ctrl+D");
  add("delete", "Delete", Trash2, () => deleteNodes(store, ids), "Del");
  if (canGroup(doc, ids)) add("group", "Group", Group, () => group(store), "Ctrl+G");
  if (ids.length === 1 && node.type === "frame" && node.parentId) {
    add("ungroup", "Ungroup", Ungroup, () => ungroup(store), "Ctrl+Shift+G");
  }
  add("front", "Bring to front", ArrowUpToLine, () => reorderZ(store, "front"), "]");
  add("forward", "Bring forward", ArrowUp, () => reorderZ(store, "forward"), "Ctrl+]");
  add("backward", "Send backward", ArrowDown, () => reorderZ(store, "backward"), "Ctrl+[");
  add("back", "Send to back", ArrowDownToLine, () => reorderZ(store, "back"), "[");
  if (ids.every((id) => isFree(doc.nodes[id]))) {
    add("align-left", "Align left", AlignStartVertical, () => alignSelection(store, "left"));
    add("align-centre", "Align centres", AlignCenterVertical, () =>
      alignSelection(store, "centre"),
    );
    add("align-right", "Align right", AlignEndVertical, () => alignSelection(store, "right"));
    add("align-top", "Align top", AlignStartHorizontal, () => alignSelection(store, "top"));
    add("align-middle", "Align middles", AlignCenterHorizontal, () =>
      alignSelection(store, "middle"),
    );
    add("align-bottom", "Align bottom", AlignEndHorizontal, () => alignSelection(store, "bottom"));
    if (ids.length > 2) {
      add("dist-x", "Distribute horizontally", AlignHorizontalDistributeCenter, () =>
        distributeSelection(store, "x"),
      );
      add("dist-y", "Distribute vertically", AlignVerticalDistributeCenter, () =>
        distributeSelection(store, "y"),
      );
    }
  }
  if (ids.length === 1 && node.parentId) {
    if (node.type === "instance") {
      add("edit-component", "Edit main component", Pencil, () =>
        editComponent(node.props.componentId),
      );
      add("detach", "Detach instance", Unlink, () => detach(store, node.id));
    } else {
      add("component", "Create component", Component, () => createComponent(store, node.id));
    }
  }
  add(
    "hidden",
    node.hidden ? "Show" : "Hide",
    node.hidden ? Eye : EyeOff,
    () => toggleHidden(store, node.id),
    "Ctrl+Shift+H",
  );
  add(
    "locked",
    node.locked ? "Unlock" : "Lock",
    node.locked ? Unlock : Lock,
    () => toggleLocked(store, node.id),
    "Ctrl+Shift+L",
  );
  return out;
}
