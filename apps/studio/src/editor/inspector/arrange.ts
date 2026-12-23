/** Place, size, align, mirror and pin what is selected. One call is one undo step. */
import type { Operation, RuneNode, StyleProps } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { parentSize, run, styleOp, styleTarget, targetsOf } from "../commands.ts";
import { type AlignMode, align, distribute } from "../geometry/align.ts";
import type { Rect } from "../geometry/rect.ts";
import { isFree } from "../selection.ts";

export type Against = "selection" | "parent" | "page";
export type PinValue = NonNullable<NonNullable<StyleProps["pin"]>["x"]>;

const round = (n: number) => Math.round(n * 100) / 100;

/** What applies at the current screen size. */
export function deviceStyle(store: EditorStore, node: RuneNode): StyleProps {
  return { ...node.style.base, ...node.style[styleTarget(store)] };
}

const selected = (store: EditorStore) =>
  targetsOf(store).flatMap((id) => store.getState().doc.nodes[id] ?? []);

const parentCss = (store: EditorStore, node: RuneNode) =>
  node.parentId ? getBridge(store)?.style(node.parentId) : undefined;

/** Moves free elements to a place inside their parent. */
export function placeAt(store: EditorStore, at: { left?: number; top?: number }): void {
  const ids = selected(store)
    .filter((n) => isFree(n))
    .map((n) => n.id);
  const far = at.left === undefined ? "bottom" : "right";
  run(
    store,
    ids.map((id) => styleOp(store, id, at, [far])),
    "Move",
    `place:${Object.keys(at)}:${ids}`,
  );
}

/** Sets one side; with `ratio` the other side follows. */
export function sizeTo(
  store: EditorStore,
  axis: "width" | "height",
  value: number | string,
  ratio: boolean,
): void {
  const other = axis === "width" ? "height" : "width";
  const nodes = selected(store);
  const ops = nodes.map((node) => {
    const box = getBridge(store)?.box(node.id);
    const set: Record<string, unknown> = { [axis]: value };
    if (ratio && typeof value === "number" && box && box[axis] > 0) {
      set[other] = Math.max(1, round((box[other] * value) / box[axis]));
    }
    // A page section grows with its content, so its height is a least height.
    if (node.type === "section" && set.height !== undefined) {
      set.minHeight = set.height;
      delete set.height;
    }
    return styleOp(store, node.id, set);
  });
  run(store, ops, "Resize", `size:${axis}:${nodes.map((n) => n.id)}`);
}

const CROSS = {
  left: "flex-start",
  centre: "center",
  right: "flex-end",
  top: "flex-start",
  middle: "center",
  bottom: "flex-end",
} as const;
const isX = (mode: AlignMode) => mode === "left" || mode === "centre" || mode === "right";

/** Elements in a row or column can be aligned across it; free ones in any direction. */
export function canAlign(store: EditorStore, mode: AlignMode): boolean {
  const nodes = selected(store);
  return (
    nodes.length > 0 &&
    nodes.every((node) => {
      if (isFree(node)) return true;
      const css = parentCss(store, node);
      if (!css?.display.includes("flex")) return false;
      return css.flexDirection.startsWith("column") === isX(mode);
    })
  );
}

export function alignTo(store: EditorStore, mode: AlignMode, against: Against): void {
  const bridge = getBridge(store);
  const nodes = selected(store);
  if (!bridge) return;
  const free = nodes.filter((n) => isFree(n));
  const rects = free.map((n) => bridge.rect(n.id) ?? { x: 0, y: 0, w: 0, h: 0 });
  const container = (node: RuneNode): Rect =>
    (against === "parent" && node.parentId && bridge.rect(node.parentId)) || bridge.pageRect();
  const deltas =
    against === "selection" && free.length > 1
      ? align(rects, mode, bridge.pageRect())
      : free.map((node, i) => align([rects[i]!], mode, container(node))[0]!);
  const ops: Operation[] = free.flatMap((node, i) => {
    const box = bridge.box(node.id);
    const { dx, dy } = deltas[i]!;
    if (!box) return [];
    const at = isX(mode) ? { left: round(box.left + dx) } : { top: round(box.top + dy) };
    return [styleOp(store, node.id, at, [isX(mode) ? "right" : "bottom"])];
  });
  for (const node of nodes) {
    if (!isFree(node)) ops.push(styleOp(store, node.id, { alignSelf: CROSS[mode] }));
  }
  run(store, ops, "Align");
}

/** Equal spaces between three or more free elements. */
export function spread(store: EditorStore, axis: "x" | "y"): void {
  const bridge = getBridge(store);
  const nodes = selected(store).filter((n) => isFree(n));
  if (!bridge) return;
  const deltas = distribute(
    nodes.map((n) => bridge.rect(n.id) ?? { x: 0, y: 0, w: 0, h: 0 }),
    axis,
  );
  const ops = nodes.flatMap((node, i) => {
    const box = bridge.box(node.id);
    if (!box) return [];
    const { dx, dy } = deltas[i]!;
    return [
      axis === "x"
        ? styleOp(store, node.id, { left: round(box.left + dx) }, ["right"])
        : styleOp(store, node.id, { top: round(box.top + dy) }, ["bottom"]),
    ];
  });
  run(store, ops, "Distribute");
}

function transformOps(
  store: EditorStore,
  change: (now: NonNullable<StyleProps["transform"]>) => NonNullable<StyleProps["transform"]>,
): Operation[] {
  return selected(store).map((node) => {
    const next = Object.fromEntries(
      Object.entries(change(deviceStyle(store, node).transform ?? {})).filter(
        ([, v]) => v !== undefined && v !== false,
      ),
    );
    return Object.keys(next).length > 0
      ? styleOp(store, node.id, { transform: next })
      : styleOp(store, node.id, {}, ["transform"]);
  });
}

export function rotateTo(store: EditorStore, rotate: number): void {
  const key = selected(store).map((n) => n.id);
  run(
    store,
    transformOps(store, (t) => ({ ...t, rotate: rotate || undefined })),
    "Rotate",
    `rotate:${key}`,
  );
}

/** Pictures are mirrored in their frame; everything else is mirrored as a whole. */
export function flip(store: EditorStore, axis: "x" | "y"): void {
  const key = axis === "x" ? "horizontal" : "vertical";
  const mirror = axis === "x" ? "flipX" : "flipY";
  const ops = selected(store).map((node, i): Operation => {
    if (node.type !== "image") {
      return transformOps(store, (t) => ({ ...t, [mirror]: !t[mirror] }))[i]!;
    }
    const next = { ...node.props.flip, [key]: !node.props.flip?.[key] };
    return next.horizontal || next.vertical
      ? { type: "node.updateProps", params: { nodeId: node.id, props: { flip: next } } }
      : { type: "node.updateProps", params: { nodeId: node.id, unset: ["flip"] } };
  });
  run(store, ops, "Flip");
}

export const isFlipped = (node: RuneNode, style: StyleProps, axis: "x" | "y"): boolean =>
  node.type === "image"
    ? Boolean(axis === "x" ? node.props.flip?.horizontal : node.props.flip?.vertical)
    : Boolean(axis === "x" ? style.transform?.flipX : style.transform?.flipY);

/** What happens to a free element when its parent changes size. */
export function pinTo(store: EditorStore, axis: "x" | "y", value: PinValue): void {
  const bridge = getBridge(store);
  const ops = selected(store).flatMap((node) => {
    if (!isFree(node)) return [];
    const box = bridge?.box(node.id);
    const parent = parentSize(store, node.id);
    if (!box || !parent) return [];
    const style = deviceStyle(store, node);
    const pin = {
      ...style.pin,
      [axis]: value,
      parentWidth: parent.width,
      parentHeight: parent.height,
    };
    const sized = (a: "x" | "y") => pin[a] === "both" || pin[a] === "scale";
    return [
      styleOp(
        store,
        node.id,
        {
          left: round(box.left),
          top: round(box.top),
          ...((sized("x") || typeof style.width === "number") && { width: round(box.width) }),
          ...((sized("y") || typeof style.height === "number") && { height: round(box.height) }),
          pin,
        },
        ["right", "bottom"],
      ),
    ];
  });
  run(store, ops, "Resizing");
}

/** Lifts elements out of the flow where they are, or puts them back into it. */
export function setPlacement(store: EditorStore, place: "flow" | "free" | "sticky"): void {
  const bridge = getBridge(store);
  const ops = selected(store).flatMap((node): Operation[] => {
    const offsets = ["left", "top", "right", "bottom", "pin"].filter(
      (k) => k in (node.style[styleTarget(store)] ?? {}),
    );
    if (place === "flow") return [styleOp(store, node.id, {}, ["position", ...offsets])];
    if (place === "sticky") {
      return [
        styleOp(
          store,
          node.id,
          { position: "sticky", top: 0 },
          offsets.filter((k) => k !== "top"),
        ),
      ];
    }
    if (isFree(node)) return [];
    const box = bridge?.box(node.id);
    const parent = store.getState().doc.nodes[node.parentId ?? ""];
    if (!box || !parent) return [];
    const from = originOf(store, parent);
    // The parent keeps its room: without it, a parent that hugs would shrink and move away.
    const room = parent.type === "frame" ? bridge?.box(parent.id) : null;
    const own = deviceStyle(store, parent);
    const hold = {
      ...(from.isStatic && parent.type !== "root" && { position: "relative" }),
      ...(room && own.width === undefined && !own.minWidth && { minWidth: round(room.width) }),
      ...(room && own.height === undefined && !own.minHeight && { minHeight: round(room.height) }),
    };
    return [
      ...(Object.keys(hold).length > 0 ? [styleOp(store, parent.id, hold)] : []),
      styleOp(
        store,
        node.id,
        {
          position: "absolute",
          left: round(box.left - from.x),
          top: round(box.top - from.y),
          width: Math.ceil(box.width),
        },
        ["right", "bottom", "pin"],
      ),
    ];
  });
  run(store, ops, "Position");
}

/** Where a parent's inner corner is, measured in the box its children are measured in. */
export function originOf(store: EditorStore, parent: RuneNode) {
  const bridge = getBridge(store);
  const css = bridge?.style(parent.id);
  const box = bridge?.box(parent.id);
  if (!css || !box || css.position !== "static") return { x: 0, y: 0, isStatic: false };
  return {
    x: box.left + (Number.parseFloat(css.marginLeft) || 0) + Number.parseFloat(css.borderLeftWidth),
    y: box.top + (Number.parseFloat(css.marginTop) || 0) + Number.parseFloat(css.borderTopWidth),
    isStatic: true,
  };
}
