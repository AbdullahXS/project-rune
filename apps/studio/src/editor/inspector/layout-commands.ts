/** Turning auto layout on, over and off without anything jumping. */
import type { Operation, RuneNode } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run, styleOp } from "../commands.ts";
import type { Rect } from "../geometry/rect.ts";
import { isFree } from "../selection.ts";
import { deviceStyle, originOf } from "./arrange.ts";

export type LayoutKind = "none" | "row" | "column" | "grid";

export function layoutKind(display: unknown, direction: unknown): LayoutKind {
  if (display === "grid") return "grid";
  if (display !== "flex" && display !== "inline-flex") return "none";
  return String(direction ?? "row").startsWith("column") ? "column" : "row";
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** Reading order, direction and spacing of boxes that were placed by hand. */
export function inferLayout(boxes: readonly Rect[]): {
  kind: "row" | "column";
  order: number[];
  gap: number;
} {
  const order = boxes.map((_, i) => i);
  const gaps = (axis: "x" | "y", size: "w" | "h") => {
    const sorted = [...order].sort((a, b) => boxes[a]![axis] - boxes[b]![axis]);
    return {
      sorted,
      gaps: sorted.slice(1).map((id, i) => {
        const before = boxes[sorted[i]!]!;
        return boxes[id]![axis] - (before[axis] + before[size]);
      }),
    };
  };
  const across = gaps("x", "w");
  const down = gaps("y", "h");
  const overlap = (list: number[]) => list.reduce((n, g) => n + Math.min(0, g), 0);
  // The direction in which the boxes get in each other's way less.
  const kind = overlap(across.gaps) > overlap(down.gaps) ? "row" : "column";
  const chosen = kind === "row" ? across : down;
  return {
    kind,
    order: chosen.sorted,
    gap: Math.max(0, Math.round(median(chosen.gaps) ?? 16)),
  };
}

const childrenOf = (store: EditorStore, node: RuneNode) =>
  node.children.flatMap((id) => {
    const child = store.getState().doc.nodes[id];
    return child && !child.hidden ? [child] : [];
  });

/** Lays out the children. Those placed by hand give the order, spacing and padding. */
export function addLayout(store: EditorStore, node: RuneNode, wanted?: "row" | "column" | "grid") {
  const bridge = getBridge(store);
  const placed = childrenOf(store, node).flatMap((child) => {
    const box = isFree(child) ? bridge?.box(child.id) : null;
    return box ? [{ child, rect: { x: box.left, y: box.top, w: box.width, h: box.height } }] : [];
  });
  const found = placed.length > 0 ? inferLayout(placed.map((p) => p.rect)) : null;
  const kind = wanted ?? found?.kind ?? "column";
  const style = deviceStyle(store, node);
  const ops: Operation[] = [
    styleOp(store, node.id, {
      ...(kind === "grid"
        ? { display: "grid", ...(!style.gridTemplateColumns && { gridColumns: 2 }) }
        : { display: "flex", flexDirection: kind }),
      ...(style.gap === undefined && { gap: found?.gap ?? 16 }),
      ...(found && {
        paddingTop: Math.max(0, Math.round(Math.min(...placed.map((p) => p.rect.y)))),
        paddingLeft: Math.max(0, Math.round(Math.min(...placed.map((p) => p.rect.x)))),
        alignItems: "flex-start",
      }),
    }),
  ];
  if (found) {
    for (const { child } of placed) {
      ops.push(styleOp(store, child.id, {}, ["position", "left", "top", "right", "bottom", "pin"]));
    }
    found.order.forEach((at, index) => {
      ops.push({
        type: "node.move",
        params: { nodeId: placed[at]!.child.id, parentId: node.id, index },
      });
    });
  }
  run(store, ops, "Auto layout");
}

const LAYOUT_KEYS = [
  "flexDirection",
  "flexWrap",
  "justifyContent",
  "alignItems",
  "alignContent",
  "justifyItems",
  "gap",
  "rowGap",
  "columnGap",
  "gridColumns",
  "gridTemplateColumns",
  "gridTemplateRows",
];
const SELF_KEYS = [
  "alignSelf",
  "justifySelf",
  "flexGrow",
  "flexShrink",
  "order",
  "gridColumnSpan",
  "gridRowSpan",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
];
/** Their height follows from their content at a given width. */
const FLOWS = new Set(["text", "heading", "button", "link"]);

/** Takes the layout away and leaves every element exactly where it is. */
export function removeLayout(store: EditorStore, node: RuneNode): void {
  const bridge = getBridge(store);
  const css = bridge?.style(node.id);
  const box = bridge?.box(node.id);
  if (!bridge || !css || !box) return;
  const from = originOf(store, node);
  const style = deviceStyle(store, node);
  const size = Math.round(box.height);
  const ops: Operation[] = [
    styleOp(
      store,
      node.id,
      {
        display: "block",
        ...(from.isStatic && { position: "relative" }),
        ...(node.type === "section" ? { minHeight: size } : { height: size }),
        ...(node.type !== "section" &&
          style.width === undefined && { width: Math.ceil(box.width) }),
      },
      LAYOUT_KEYS,
    ),
  ];
  for (const child of childrenOf(store, node)) {
    const at = bridge.box(child.id);
    const own = bridge.style(child.id);
    if (!at || !own || isFree(child)) continue;
    ops.push(
      styleOp(
        store,
        child.id,
        {
          position: "absolute",
          left: Math.round(at.left + (Number.parseFloat(own.marginLeft) || 0) - from.x),
          top: Math.round(at.top + (Number.parseFloat(own.marginTop) || 0) - from.y),
          // One more pixel, so text that just fitted does not break differently.
          width: Math.ceil(at.width) + (FLOWS.has(child.type) ? 1 : 0),
          ...(!FLOWS.has(child.type) && { height: Math.round(at.height) }),
        },
        SELF_KEYS,
      ),
    );
  }
  run(store, ops, "Remove auto layout");
}
