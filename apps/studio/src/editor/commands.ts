import { createId, type Operation, type RuneDocument, type RuneNode } from "@rune/document";
import { reportError } from "../engine/errors.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { getBridge, type LayoutBox } from "./bridge.ts";
import { storyPart } from "./editorial/story.ts";
import { type AlignMode, align, distribute } from "./geometry/align.ts";
import { type Rect, union } from "./geometry/rect.ts";
import { resolveTarget } from "./inspector/style-target.ts";
import { isFree, topLevel, viewRootId } from "./selection.ts";
import { firstChild, type MoveParams, selectableParent, siblingMove } from "./structure.ts";

/** User-level structure commands. Every document change goes through `dispatch` (document ops). */

const nodeOf = (store: EditorStore, id: string) => store.getState().doc.nodes[id];

export function run(store: EditorStore, ops: Operation[], label: string, coalesceKey?: string) {
  if (ops.length === 0) return true;
  const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
  if (!r.ok) reportError(new Error(r.error.message), label);
  return r.ok;
}

export const styleTarget = (store: EditorStore) => resolveTarget(store.getState().viewport, false);

export function styleOp(
  store: EditorStore,
  nodeId: string,
  set: Record<string, unknown>,
  unset?: string[],
): Operation {
  return {
    type: "node.updateStyle",
    params: {
      nodeId,
      target: styleTarget(store),
      set: withPin(store, nodeId, set),
      ...(unset?.length && { unset }),
    },
  };
}

/** Size of the box a free element is placed in. */
export function parentSize(store: EditorStore, nodeId: string) {
  const css = getBridge(store)?.style(nodeId);
  if (!css) return null;
  const sum = (...names: string[]) =>
    names.reduce((n, name) => n + (Number.parseFloat(css.getPropertyValue(name)) || 0), 0);
  const width = sum("left", "margin-left", "width", "margin-right", "right");
  const height = sum("top", "margin-top", "height", "margin-bottom", "bottom");
  return width >= 1 && height >= 1 ? { width: round(width), height: round(height) } : null;
}

/** A pinned element's pixels belong to the parent size they were measured in: write both. */
function withPin(store: EditorStore, nodeId: string, set: Record<string, unknown>) {
  const style = nodeOf(store, nodeId)?.style;
  const now = { ...style?.base, ...style?.[styleTarget(store)] };
  const { pin } = now;
  const keys = ["left", "top", "width", "height"] as const;
  if (!pin || "pin" in set || !keys.some((k) => k in set)) return set;
  const size = parentSize(store, nodeId);
  const box = getBridge(store)?.box(nodeId);
  if (!size || !box) return set;
  if (size.width === pin.parentWidth && size.height === pin.parentHeight) return set;
  const measured = keys.flatMap((k) => (typeof now[k] === "number" ? [[k, round(box[k])]] : []));
  return {
    ...Object.fromEntries(measured),
    ...set,
    pin: { ...pin, parentWidth: size.width, parentHeight: size.height },
  };
}

/** The node followed by the rest of the selection, or just the node when it is not selected. */
export function targetsOf(store: EditorStore, id?: string): string[] {
  const { doc, selected } = store.getState();
  if (id && !selected.includes(id)) return topLevel(doc, [id]);
  return topLevel(doc, selected);
}

export function deleteNodes(store: EditorStore, ids: readonly string[]): void {
  const viewRoot = viewRootId(store.getState());
  run(
    store,
    ids
      .filter((id) => id !== viewRoot && nodeOf(store, id)?.parentId != null)
      .map((nodeId) => ({ type: "node.delete", params: { nodeId } })),
    "Delete",
  );
}

export function duplicateNodes(store: EditorStore, ids: readonly string[]): void {
  const { doc } = store.getState();
  const copies: string[] = [];
  const ops: Operation[] = [];
  for (const id of ids) {
    const node = doc.nodes[id];
    if (!node || node.parentId === null) continue;
    const newId = createId("n");
    copies.push(newId);
    ops.push({ type: "node.duplicate", params: { nodeId: id, newId } });
    const part = storyPart(doc, id);
    if (part) {
      const { text, runs } = part.node.props;
      ops.push({
        type: "node.updateProps",
        params: {
          nodeId: newId,
          props: { text, ...(runs && { runs }) },
          unset: runs ? [] : ["runs"],
        },
      });
    }
    // Freeform copies are offset so they do not hide the original.
    const { left, top } = node.style.base;
    if (isFree(node) && typeof left === "number" && typeof top === "number") {
      ops.push(styleOp(store, newId, { left: left + 16, top: top + 16 }));
    }
  }
  if (run(store, ops, "Duplicate")) store.getState().selectMany(copies);
}

export const duplicateNode = (store: EditorStore, id: string) =>
  duplicateNodes(store, targetsOf(store, id));
export const deleteNode = (store: EditorStore, id: string) =>
  deleteNodes(store, targetsOf(store, id));

export function toggleHidden(store: EditorStore, id: string): void {
  const node = nodeOf(store, id);
  if (!node) return;
  run(
    store,
    targetsOf(store, id).map((nodeId) => ({
      type: "node.setHidden",
      params: { nodeId, hidden: !node.hidden },
    })),
    node.hidden ? "Show" : "Hide",
  );
}

export function toggleLocked(store: EditorStore, id: string): void {
  const node = nodeOf(store, id);
  if (!node) return;
  run(
    store,
    targetsOf(store, id).map((nodeId) => ({
      type: "node.setLocked",
      params: { nodeId, locked: !node.locked },
    })),
    node.locked ? "Unlock" : "Lock",
  );
}

export function renameNode(store: EditorStore, id: string, name: string): void {
  const node = nodeOf(store, id);
  if (!node) return;
  const next = name.trim().slice(0, 120);
  if ((node.name ?? "") === next) return;
  run(store, [{ type: "node.rename", params: { nodeId: id, name: next || null } }], "Rename");
}

export function moveNode(store: EditorStore, params: MoveParams): boolean {
  return run(store, [{ type: "node.move", params }], "Move");
}

export function moveAmongSiblings(store: EditorStore, id: string, dir: -1 | 1): void {
  const params = siblingMove(store.getState().doc, id, dir);
  if (params) moveNode(store, params);
}

// ── z-order ───────────────────────────────────────────────────────────────────

export type ZOrder = "front" | "forward" | "backward" | "back";

/** Later siblings paint above earlier ones, so z-order is child order. */
export function reorderZ(store: EditorStore, mode: ZOrder): void {
  const ids = targetsOf(store);
  const doc = store.getState().doc;
  const lists = new Map<string, string[]>();
  const ops: Operation[] = [];
  const ordered = mode === "back" || mode === "forward" ? [...ids].reverse() : ids;
  for (const nodeId of ordered) {
    const parentId = doc.nodes[nodeId]?.parentId;
    if (!parentId) continue;
    const list = lists.get(parentId) ?? [...(doc.nodes[parentId]?.children ?? [])];
    lists.set(parentId, list);
    const at = list.indexOf(nodeId);
    const to =
      mode === "front"
        ? list.length - 1
        : mode === "back"
          ? 0
          : Math.min(list.length - 1, Math.max(0, at + (mode === "forward" ? 1 : -1)));
    if (to === at) continue;
    list.splice(at, 1);
    list.splice(to, 0, nodeId);
    ops.push({ type: "node.move", params: { nodeId, parentId, index: to } });
  }
  run(store, ops, "Change order");
}

// ── nudge, align, distribute ──────────────────────────────────────────────────

const round = (n: number) => Math.round(n * 100) / 100;

function freeBoxes(store: EditorStore): { id: string; box: LayoutBox; rect: Rect }[] {
  const bridge = getBridge(store);
  const { doc } = store.getState();
  return targetsOf(store).flatMap((id) => {
    if (!isFree(doc.nodes[id])) return [];
    const box = bridge?.box(id);
    const rect = bridge?.rect(id);
    return box && rect ? [{ id, box, rect }] : [];
  });
}

const moveOp = (store: EditorStore, id: string, box: LayoutBox, dx: number, dy: number) =>
  styleOp(store, id, { left: round(box.left + dx), top: round(box.top + dy) }, ["right", "bottom"]);

/** Moves positioned nodes. Returns false when nothing selected can be moved this way. */
export function nudge(store: EditorStore, dx: number, dy: number): boolean {
  const { doc } = store.getState();
  const free = targetsOf(store).filter((id) => isFree(doc.nodes[id]));
  if (free.length === 0) return false;
  const bridge = getBridge(store);
  const ops = free.flatMap((id) => {
    const style = doc.nodes[id]!.style;
    const at = { ...style.base, ...style[styleTarget(store)] };
    const box =
      typeof at.left === "number" && typeof at.top === "number"
        ? { left: at.left, top: at.top, width: 0, height: 0 }
        : bridge?.box(id);
    return box ? [moveOp(store, id, box, dx, dy)] : [];
  });
  run(store, ops, "Nudge", `nudge:${free.join(",")}`);
  return true;
}

export function alignSelection(store: EditorStore, mode: AlignMode): void {
  const items = freeBoxes(store);
  const bridge = getBridge(store);
  if (!bridge || items.length === 0) return;
  const deltas = align(
    items.map((i) => i.rect),
    mode,
    bridge.pageRect(),
  );
  run(
    store,
    items.map((i, n) => moveOp(store, i.id, i.box, deltas[n]!.dx, deltas[n]!.dy)),
    "Align",
  );
}

export function distributeSelection(store: EditorStore, axis: "x" | "y"): void {
  const items = freeBoxes(store);
  const deltas = distribute(
    items.map((i) => i.rect),
    axis,
  );
  run(
    store,
    items.map((i, n) => moveOp(store, i.id, i.box, deltas[n]!.dx, deltas[n]!.dy)),
    "Distribute",
  );
}

// ── group / ungroup ───────────────────────────────────────────────────────────

export function canGroup(doc: RuneDocument, ids: readonly string[]): boolean {
  const parent = doc.nodes[ids[0] ?? ""]?.parentId;
  return Boolean(
    parent &&
      ids.every((id) => doc.nodes[id]?.parentId === parent && doc.nodes[id]?.type !== "section"),
  );
}

export function group(store: EditorStore): void {
  const { doc } = store.getState();
  const ids = targetsOf(store);
  if (!canGroup(doc, ids)) return;
  const parentId = doc.nodes[ids[0]!]!.parentId!;
  const index = doc.nodes[parentId]!.children.indexOf(ids[0]!);
  const groupId = createId("n");
  const boxes = freeBoxes(store);
  const free = boxes.length === ids.length;
  const bounds = union(
    boxes.map((b) => ({ x: b.box.left, y: b.box.top, w: b.box.width, h: b.box.height })),
  );
  const style = free
    ? {
        base: {
          position: "absolute",
          left: round(bounds.x),
          top: round(bounds.y),
          width: round(bounds.w),
          height: round(bounds.h),
        },
      }
    : { base: {} };
  const ops: Operation[] = [
    {
      type: "node.insert",
      params: { parentId, index, node: { id: groupId, type: "frame", name: "Group", style } },
    },
    ...ids.map((nodeId, i) => ({
      type: "node.move",
      params: { nodeId, parentId: groupId, index: i },
    })),
    ...(free ? boxes.map((b) => moveOp(store, b.id, b.box, -bounds.x, -bounds.y)) : []),
  ];
  if (run(store, ops, "Group")) store.getState().select(groupId);
}

/** A frame with elements in it. A form or a table has none, and would only be deleted. */
export function canUngroup(node: RuneNode | undefined): boolean {
  return node?.type === "frame" && node.parentId !== null && node.children.length > 0;
}

export function ungroup(store: EditorStore): void {
  const { doc, selection } = store.getState();
  const frame = selection ? doc.nodes[selection] : undefined;
  if (!frame?.parentId || !canUngroup(frame)) return;
  const parent = doc.nodes[frame.parentId]!;
  const index = parent.children.indexOf(frame.id);
  const bridge = getBridge(store);
  const offset = isFree(frame) ? bridge?.box(frame.id) : null;
  const moves = offset
    ? frame.children.flatMap((id) => {
        const box = isFree(doc.nodes[id]) ? bridge?.box(id) : null;
        return box ? [moveOp(store, id, box, offset.left, offset.top)] : [];
      })
    : [];
  const children = [...frame.children];
  const ops: Operation[] = [
    ...children.map((nodeId, i) => ({
      type: "node.move",
      params: { nodeId, parentId: parent.id, index: index + i },
    })),
    ...moves,
    { type: "node.delete", params: { nodeId: frame.id } },
  ];
  if (run(store, ops, "Ungroup")) store.getState().selectMany(children);
}

// ── components ────────────────────────────────────────────────────────────────

export function createComponent(store: EditorStore, nodeId: string): void {
  const { doc } = store.getState();
  const node = doc.nodes[nodeId];
  if (!node || node.parentId === null || node.type === "instance") return;
  const count = Object.keys(doc.components ?? {}).length;
  const instanceId = createId("n");
  const name = (node.name ?? `Component ${count + 1}`).slice(0, 120);
  if (
    run(
      store,
      [{ type: "component.create", params: { nodeId, name, instanceId } }],
      "Create component",
    )
  ) {
    store.getState().select(instanceId);
  }
}

export function detach(store: EditorStore, instanceId: string): void {
  const newId = createId("n");
  if (run(store, [{ type: "component.detach", params: { instanceId, newId } }], "Detach")) {
    store.getState().select(newId);
  }
}

// ── selection movement ────────────────────────────────────────────────────────

export function selectParent(store: EditorStore): void {
  const { selection, doc, componentId, editComponent } = store.getState();
  if (selection) store.getState().select(selectableParent(doc, selection));
  else if (componentId) editComponent(null);
}

export function selectFirstChild(store: EditorStore): boolean {
  const { selection, doc } = store.getState();
  const child = selection ? firstChild(doc, selection) : null;
  if (!child) return false;
  store.getState().select(child);
  return true;
}
