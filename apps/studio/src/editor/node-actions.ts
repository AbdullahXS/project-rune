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
  Brush,
  ClipboardPaste,
  Component,
  Copy,
  CopyPlus,
  Equal,
  Eye,
  EyeOff,
  FileCode,
  FlipHorizontal2,
  FlipVertical2,
  Grid2x2,
  Group,
  ImageDown,
  Layers2,
  LayoutList,
  Lock,
  type LucideIcon,
  MessageCirclePlus,
  PaintBucket,
  Paintbrush,
  Pencil,
  PenTool,
  Rainbow,
  Scaling,
  Scissors,
  Shuffle,
  Spline,
  TextCursor,
  Trash2,
  Ungroup,
  Unlink,
  Unlock,
} from "lucide-react";
import { reachesOthers } from "../api/server.ts";
import { talk, writeComment } from "../comments/talk.ts";
import { reportError } from "../engine/errors.ts";
import { engineSettings } from "../engine/settings.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { duplicateAgain } from "./canvas/duplicates.ts";
import {
  autoLayout,
  canAutoLayout,
  flipSelection,
  hasAutoLayout,
  selectSame,
  traitOf,
} from "./canvas/edit-commands.ts";
import { editableText } from "./canvas/inline-edit.ts";
import { pasteInPlace, pasteOver } from "./canvas/paste-modes.ts";
import { toolState } from "./canvas/tool-state.ts";
import { getView } from "./canvas/view.ts";
import { copySelection, cutSelection, paste, readClipboard } from "./clipboard.ts";
import {
  alignSelection,
  canGroup,
  canUngroup,
  createComponent,
  deleteNodes,
  detach,
  distributeSelection,
  group,
  reorderZ,
  targetsOf,
  toggleHidden,
  toggleLocked,
  ungroup,
} from "./commands.ts";
import { editorExtensions } from "./extensions.ts";
import { openDesignDialog } from "./generate/state.ts";
import { keysNow } from "./own-keys.ts";
import { isFree } from "./selection.ts";
import { copyStyle, hasStyle, pasteStyle } from "./style-clipboard.ts";

export interface NodeAction {
  id: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
  /** Actions of one section stand together; `under` puts them in a submenu. */
  section: "clipboard" | "edit" | "arrange" | "layout" | "state";
  under?: "Copy as" | "Order" | "Align" | "Select same";
  run(): void;
}

const SAME = [
  ["type", "Type"],
  ["fill", "Fill"],
  ["stroke", "Stroke"],
  ["font", "Font"],
  ["size", "Text size"],
] as const;

/** What the context menu offers for the current selection. Only actions that apply are listed. */
export function nodeActions(store: EditorStore): NodeAction[] {
  const { doc, selection, editComponent } = store.getState();
  const ids = targetsOf(store);
  const out: NodeAction[] = [];
  let section: NodeAction["section"] = "clipboard";
  let under: NodeAction["under"];
  const add = (id: string, label: string, icon: LucideIcon, run: () => void, keys?: string) => {
    const hint = keys && keysNow(keys);
    out.push({ id, label, icon, section, run, ...(hint && { hint }), ...(under && { under }) });
  };

  const node = selection ? doc.nodes[selection] : undefined;
  if (ids.length > 0) {
    add("cut", "Cut", Scissors, () => void cutSelection(store), "Ctrl+X");
    add("copy", "Copy", Copy, () => void copySelection(store), "Ctrl+C");
  }
  if (readClipboard()) add("paste", "Paste", ClipboardPaste, () => void paste(store), "Ctrl+V");
  if (readClipboard()) {
    add("paste-place", "Paste in place", ClipboardPaste, () => pasteInPlace(store), "Ctrl+Shift+V");
    if (ids.length > 0) add("paste-over", "Paste over", Layers2, () => pasteOver(store));
  }
  if (ids.length > 0) {
    under = "Copy as";
    const copyAs = (format: "png" | "svg") => {
      import("./canvas/copy-image.ts")
        .then((m) => m.copyAsImage(store, format))
        .catch((e: unknown) =>
          getView(store)?.report(e instanceof Error ? e.message : "Could not copy the picture."),
        );
    };
    add("copy-png", "PNG", ImageDown, () => copyAs("png"));
    add("copy-svg", "SVG", FileCode, () => copyAs("svg"));
    under = undefined;
  }
  if (node) add("copy-style", "Copy style", Paintbrush, () => copyStyle(store), "Ctrl+Alt+C");
  if (node && hasStyle()) {
    add("paste-style", "Paste style", PaintBucket, () => pasteStyle(store), "Ctrl+Alt+V");
  }
  section = "edit";
  // The frame's own menu: offered for a selected frame, or on a frame's empty canvas.
  const { frames, activePageId } = store.getState();
  const frame = frames.length === 1 ? frames[0]! : ids.length === 0 ? activePageId : null;
  if (frame && doc.pages[frame] && !engineSettings.getState().off.includes("generate")) {
    add("versions", "Other versions…", Shuffle, () =>
      openDesignDialog({ kind: "versions", pageId: frame }),
    );
    if (doc.pages[frame].artboard) {
      add("size", "Other size…", Scaling, () => openDesignDialog({ kind: "size", pageId: frame }));
    }
  }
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

  const picture =
    ids.length === 1 && node.type === "image" ? doc.assets[node.props.assetId ?? ""] : undefined;
  if (picture?.kind === "image" && picture.storage.mime !== "image/gif") {
    add("edit-photo", "Edit photo", Brush, () => store.getState().editPhoto(picture.id));
  }

  const words = ids.length === 1 && editableText(node);
  if (words) {
    add("edit-text", "Edit text", TextCursor, () => getView(store)?.editText(node.id), "Enter");
  }
  if (ids.length === 1 && (node.type === "text" || node.type === "heading")) {
    add("outline-text", "Turn into outlines", Spline, () => {
      import("./text/outline-text.ts")
        .then((m) => m.outlineText(store, node.id))
        .catch((e: unknown) => reportError(e, "outline text").message)
        .then((problem) => problem && getView(store)?.report(problem));
    });
    add("bend-text", "Set on a curve", Rainbow, () => {
      import("./text/bend-command.ts")
        .then((m) => m.bendText(store, node.id))
        .catch((e: unknown) => reportError(e, "bend text").message)
        .then((problem) => problem && getView(store)?.report(problem));
    });
  }
  add("duplicate", "Duplicate", CopyPlus, () => duplicateAgain(store, ids), "Ctrl+D");
  // Only where there is somebody to talk to.
  if (ids.length === 1 && reachesOthers() && talk.getState().talk?.can_comment) {
    add("comment-on", "Comment on this…", MessageCirclePlus, () => writeComment(store));
  }
  if (node.type !== "section") {
    add("repeat", "Repeat…", Grid2x2, () =>
      toolState.setState({ repeat: { columns: 3, rows: 1, gap: 24 } }),
    );
  }
  add("delete", "Delete", Trash2, () => deleteNodes(store, ids), "Del");
  section = "arrange";
  if (canGroup(doc, ids)) add("group", "Group", Group, () => group(store), "Ctrl+G");
  if (ids.length === 1 && canUngroup(node)) {
    add("ungroup", "Ungroup", Ungroup, () => ungroup(store), "Ctrl+Shift+G");
  }
  if (canAutoLayout(doc, ids)) {
    const on = ids.length === 1 && hasAutoLayout(node);
    add(
      "auto-layout",
      on ? "Remove auto layout" : "Auto layout",
      LayoutList,
      () => autoLayout(store),
      "Shift+A",
    );
  }
  under = "Order";
  add("front", "Bring to front", ArrowUpToLine, () => reorderZ(store, "front"), "]");
  add("forward", "Bring forward", ArrowUp, () => reorderZ(store, "forward"), "Ctrl+]");
  add("backward", "Send backward", ArrowDown, () => reorderZ(store, "backward"), "Ctrl+[");
  add("back", "Send to back", ArrowDownToLine, () => reorderZ(store, "back"), "[");
  under = "Align";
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
  under = undefined;
  // lucide names these after the axis, not the direction.
  add("flip-x", "Flip horizontally", FlipVertical2, () => flipSelection(store, "x"), "Shift+H");
  add("flip-y", "Flip vertically", FlipHorizontal2, () => flipSelection(store, "y"), "Shift+V");
  under = "Select same";
  for (const [trait, label] of SAME) {
    const value = traitOf(doc, node, trait);
    if (value !== null && value !== "") {
      add(`same-${trait}`, label, Equal, () => selectSame(store, trait));
    }
  }
  under = undefined;
  section = "state";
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
