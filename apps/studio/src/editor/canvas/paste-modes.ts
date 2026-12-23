/** Paste exactly where it was, or on top of the selection. */
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { type Clipboard, paste, readClipboard } from "../clipboard.ts";
import { targetsOf } from "../commands.ts";
import { union } from "../geometry/rect.ts";
import { ancestors, isFree, viewRootId } from "../selection.ts";

/** Without its old parent an item is not moved aside from its original. */
const loose = (clip: Clipboard, dx = 0, dy = 0): Clipboard => ({
  ...clip,
  items: clip.items.map((item) => {
    const base = item.spec.style?.base;
    const moved =
      base && typeof base.left === "number" && typeof base.top === "number"
        ? { ...base, left: Math.round(base.left + dx), top: Math.round(base.top + dy) }
        : base;
    return {
      ...item,
      parentId: null,
      spec: { ...item.spec, ...(moved && { style: { ...item.spec.style, base: moved } }) },
    };
  }),
});

/** Pastes with `parentId` as the target; puts the selection back when nothing was pasted. */
function pasteInto(store: EditorStore, clip: Clipboard, parentId: string | null): boolean {
  const before = store.getState().selected;
  store.getState().select(parentId);
  if (paste(store, clip)) return true;
  store.getState().selectMany(before);
  return false;
}

export function pasteInPlace(store: EditorStore): boolean {
  const clip = readClipboard();
  if (!clip?.items.length) return false;
  const state = store.getState();
  const home = clip.items[0]!.parentId;
  const here =
    home && state.doc.nodes[home] && ancestors(state.doc, home).includes(viewRootId(state));
  return pasteInto(store, loose(clip), here ? home : null);
}

/** Centred on the selection and above it. Elements in a flow go right after the selection. */
export function pasteOver(store: EditorStore): boolean {
  const clip = readClipboard();
  const { doc } = store.getState();
  const id = targetsOf(store).at(-1);
  const node = id ? doc.nodes[id] : undefined;
  if (!clip?.items.length || !node?.parentId) return false;
  const box = isFree(node) ? getBridge(store)?.box(node.id) : null;
  const rects = clip.items.flatMap(({ spec }) => {
    const { left, top, width, height } = spec.style?.base ?? {};
    const n = (v: unknown) => (typeof v === "number" ? v : 0);
    return typeof left === "number" && typeof top === "number"
      ? [{ x: left, y: top, w: n(width), h: n(height) }]
      : [];
  });
  if (!box || rects.length === 0) return paste(store, clip);
  const all = union(rects);
  const dx = box.left + (box.width - all.w) / 2 - all.x;
  const dy = box.top + (box.height - all.h) / 2 - all.y;
  return pasteInto(store, loose(clip, dx, dy), node.parentId);
}
