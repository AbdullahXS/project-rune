/** Handles for values rather than size: corners, padding, gaps, scale and repeat. */
import type { Operation, RuneDocument, StyleKey } from "@rune/document";
import { run, styleOp, styleTarget } from "../commands.ts";
import { type Point, type Rect, union } from "../geometry/rect.ts";
import type { Handle } from "../geometry/resize.ts";
import { rowOf, spaced } from "../geometry/spacing.ts";
import { typedNumber, typedPair } from "../geometry/typed.ts";
import { isFree } from "../selection.ts";
import { elementRect, layoutBox, nodeElement } from "./dom.ts";
import { MAX_COPIES, repeatNodes } from "./duplicates.ts";
import { type Gesture, type GestureEnv, inline, NO_LINES, styleNow } from "./gestures.ts";
import { previewAsset, readShape, refit, reshape } from "./live-shape.ts";
import { scaleOps } from "./scale-node.ts";
import { assetOps, shapeOf, vectorOf } from "./shape-ops.ts";
import { toolState } from "./tool-state.ts";

const round = (n: number) => Math.round(n);
const px = (text: string) => Number.parseFloat(text) || 0;

// ── corners ───────────────────────────────────────────────────────────────────

export type Corner = "nw" | "ne" | "se" | "sw";
export const CORNERS: readonly Corner[] = ["nw", "ne", "se", "sw"];
const CORNER_KEY = {
  nw: "borderTopLeftRadius",
  ne: "borderTopRightRadius",
  se: "borderBottomRightRadius",
  sw: "borderBottomLeftRadius",
} as const satisfies Record<Corner, StyleKey>;
const ROUNDED = ["frame", "section", "image", "button", "instance"];

/** Whether the element has corners that can be rounded. */
export function hasCorners(doc: RuneDocument, id: string): boolean {
  const node = doc.nodes[id];
  if (!node) return false;
  return ROUNDED.includes(node.type) || shapeOf(doc, id)?.kind === "rectangle";
}

/** The corner radius on the canvas, in pixels. */
export function cornerOf(doc: RuneDocument, id: string, el: HTMLElement, corner: Corner): number {
  const shape = shapeOf(doc, id);
  if (shape?.kind === "rectangle") return shape.radius;
  const text = el.ownerDocument.defaultView!.getComputedStyle(el)[CORNER_KEY[corner]];
  const value = text.includes("%") ? (px(text) / 100) * el.offsetWidth : px(text);
  return Math.min(value, Math.min(el.offsetWidth, el.offsetHeight) / 2);
}

export function radiusGesture(
  env: GestureEnv,
  id: string,
  corner: Corner,
  start: Point,
): Gesture | null {
  const el = nodeElement(env.frame, id);
  const { doc } = env.store.getState();
  if (!el) return null;
  const asset = vectorOf(doc, id);
  // Radii are in pixels only when the artwork is as large as its box.
  const fitted = asset && (refit(asset, el.offsetWidth, el.offsetHeight) ?? asset);
  const shape = fitted && readShape(fitted);
  const from = cornerOf(doc, id, el, corner);
  const most = Math.floor(Math.min(el.offsetWidth, el.offsetHeight) / 2);
  const angle = ((styleNow(env, id).transform?.rotate ?? 0) * Math.PI) / 180;
  const style = inline(el);
  let art = () => {};
  const restore = () => {
    art();
    art = () => {};
    style();
  };
  let value = from;
  return {
    move(p, mods) {
      const dx = p.x - start.x;
      const dy = p.y - start.y;
      const lx = (dx * Math.cos(angle) + dy * Math.sin(angle)) * (corner.includes("w") ? 1 : -1);
      const ly = (-dx * Math.sin(angle) + dy * Math.cos(angle)) * (corner.includes("n") ? 1 : -1);
      const typed = mods.typed ? typedNumber(mods.typed, from) : null;
      value = round(Math.min(most, Math.max(0, typed ?? from + (lx + ly) / 2)));
      restore();
      if (fitted && shape?.kind === "rectangle") {
        art = previewAsset(el, reshape(fitted, { ...shape, radius: value }));
      } else if (mods.altKey) el.style[CORNER_KEY[corner]] = `${value}px`;
      else el.style.borderRadius = `${value}px`;
      return { lines: NO_LINES, label: mods.typed || `${value}` };
    },
    end(_p, mods) {
      restore();
      if (value === round(from)) return;
      if (fitted && shape?.kind === "rectangle") {
        const next = reshape(fitted, { ...shape, radius: value });
        run(env.store, assetOps(doc, id, next), "Corner radius");
        return;
      }
      const op = mods.altKey
        ? styleOp(env.store, id, { [CORNER_KEY[corner]]: value })
        : styleOp(env.store, id, { borderRadius: value }, Object.values(CORNER_KEY));
      run(env.store, [op], "Corner radius");
    },
    cancel: restore,
  };
}

// ── padding and gaps of auto layout ───────────────────────────────────────────

export type Side = "top" | "right" | "bottom" | "left";
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];
const PAD_KEY = {
  top: "paddingTop",
  right: "paddingRight",
  bottom: "paddingBottom",
  left: "paddingLeft",
} as const satisfies Record<Side, StyleKey>;
const ACROSS: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

export interface LayoutHandles {
  padding: Record<Side, number>;
  /** Free space between neighbours, as boxes, and the value they share. */
  gaps: { axis: "x" | "y"; rect: Rect }[];
  gap: number;
}

/** What auto layout does inside the element, or null when it has none. */
export function layoutHandles(
  doc: RuneDocument,
  id: string,
  el: HTMLElement,
  childOf: (id: string) => HTMLElement | null,
): LayoutHandles | null {
  const node = doc.nodes[id];
  if (node?.type !== "frame" && node?.type !== "section") return null;
  const css = el.ownerDocument.defaultView!.getComputedStyle(el);
  const flex = css.display.includes("flex");
  if (!flex && !css.display.includes("grid")) return null;
  const axis = flex && css.flexDirection.startsWith("column") ? "y" : "x";
  const size = axis === "x" ? "w" : "h";
  const rects = node.children
    .slice(0, 24)
    .filter((child) => !isFree(doc.nodes[child]))
    .flatMap((child) => {
      const at = childOf(child);
      return at ? [elementRect(at)] : [];
    });
  const gaps: LayoutHandles["gaps"] = [];
  for (let i = 1; i < rects.length; i++) {
    const a = rects[i - 1]!;
    const b = rects[i]!;
    const from = a[axis] + a[size];
    const space = b[axis] - from;
    // A wrapped row starts again at the left.
    if (space < 0) continue;
    const cross = union([a, b]);
    gaps.push({
      axis,
      rect:
        axis === "x"
          ? { x: from, y: cross.y, w: space, h: cross.h }
          : { x: cross.x, y: from, w: cross.w, h: space },
    });
  }
  return {
    padding: {
      top: px(css.paddingTop),
      right: px(css.paddingRight),
      bottom: px(css.paddingBottom),
      left: px(css.paddingLeft),
    },
    gaps,
    gap: px(axis === "x" ? css.columnGap : css.rowGap),
  };
}

/** Alt changes the opposite side with it, Shift all four. */
export function paddingGesture(
  env: GestureEnv,
  id: string,
  side: Side,
  start: Point,
): Gesture | null {
  const el = nodeElement(env.frame, id);
  if (!el) return null;
  const restore = inline(el);
  const from = px(env.frame.defaultView!.getComputedStyle(el)[PAD_KEY[side]]);
  let value = from;
  const sides = (mods: { altKey: boolean; shiftKey: boolean }) =>
    mods.shiftKey ? SIDES : mods.altKey ? [side, ACROSS[side]] : [side];
  return {
    move(p, mods) {
      const by = {
        top: p.y - start.y,
        bottom: start.y - p.y,
        left: p.x - start.x,
        right: start.x - p.x,
      }[side];
      const typed = mods.typed ? typedNumber(mods.typed, from) : null;
      value = round(Math.min(10000, Math.max(0, typed ?? from + by)));
      restore();
      for (const s of sides(mods)) el.style[PAD_KEY[s]] = `${value}px`;
      return { lines: NO_LINES, label: mods.typed || `${value}` };
    },
    end(_p, mods) {
      restore();
      if (value === round(from)) return;
      const set = Object.fromEntries(sides(mods).map((s) => [PAD_KEY[s], value]));
      run(env.store, [styleOp(env.store, id, set)], "Padding");
    },
    cancel: restore,
  };
}

export function gapGesture(
  env: GestureEnv,
  id: string,
  axis: "x" | "y",
  start: Point,
): Gesture | null {
  const el = nodeElement(env.frame, id);
  if (!el) return null;
  const restore = inline(el);
  const css = env.frame.defaultView!.getComputedStyle(el);
  const from = px(axis === "x" ? css.columnGap : css.rowGap);
  const style = styleNow(env, id);
  const own = axis === "x" ? "columnGap" : "rowGap";
  const key = style.rowGap !== undefined || style.columnGap !== undefined ? own : "gap";
  let value = from;
  return {
    move(p, mods) {
      const typed = mods.typed ? typedNumber(mods.typed, from) : null;
      value = round(Math.min(10000, Math.max(0, typed ?? from + p[axis] - start[axis])));
      restore();
      el.style[own] = `${value}px`;
      return { lines: NO_LINES, label: mods.typed || `${value}` };
    },
    end() {
      restore();
      if (value === round(from)) return;
      run(env.store, [styleOp(env.store, id, { [key]: value })], "Gap");
    },
    cancel: restore,
  };
}

/** One gap for a row or column of free elements; the first one stays put. */
export function spaceGesture(
  env: GestureEnv,
  ids: readonly string[],
  at: number,
  start: Point,
): Gesture | null {
  const items = ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el ? [{ id, el, rect: elementRect(el), box: layoutBox(el), restore: inline(el) }] : [];
  });
  const rects = items.map((i) => i.rect);
  const row = rowOf(rects);
  if (!row) return null;
  const from = row.gaps[at]?.length ?? 0;
  const side = row.axis === "x" ? "left" : "top";
  let gap = from;
  const restore = () => {
    for (const i of items) i.restore();
  };
  const places = () =>
    spaced(rects, row, gap).map((to, i) => round(items[i]!.box[side] + to - rects[i]![row.axis]));
  return {
    move(p, mods) {
      const typed = mods.typed ? typedNumber(mods.typed, from) : null;
      // The pointer holds the gap it took, and every gap before it grows as well.
      gap = round(typed ?? from + (p[row.axis] - start[row.axis]) / (at + 1));
      places().forEach((to, i) => {
        items[i]!.el.style[side] = `${to}px`;
      });
      return { lines: NO_LINES, label: mods.typed || `${gap}` };
    },
    end() {
      restore();
      const to = places();
      const ops = items.flatMap((i, n) =>
        to[n] === round(i.box[side])
          ? []
          : [styleOp(env.store, i.id, { [side]: to[n] }, [side === "left" ? "right" : "bottom"])],
      );
      run(env.store, ops, "Spacing");
    },
    cancel: restore,
  };
}

// ── scale ─────────────────────────────────────────────────────────────────────

const HALF: Record<string, number> = { w: 1, n: 1, e: 0, s: 0 };

/** Where the box is held while `handle` is pulled. */
const anchorOf = (bounds: Rect, handle: Handle, centre: boolean): Point => {
  const side = (a: "w" | "n", b: "e" | "s") =>
    centre ? 0.5 : handle.includes(a) ? HALF[a]! : handle.includes(b) ? 0 : 0.5;
  return { x: bounds.x + bounds.w * side("w", "e"), y: bounds.y + bounds.h * side("n", "s") };
};

/** The operations that make the elements `k` times as large, held at `anchor`. */
export function scaleTo(
  env: GestureEnv,
  ids: readonly string[],
  k: number,
  anchor: Point,
): Operation[] {
  const { doc } = env.store.getState();
  const css = (id: string) => {
    const el = nodeElement(env.frame, id);
    return el ? px(env.frame.defaultView!.getComputedStyle(el).fontSize) : undefined;
  };
  return ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    const ops = scaleOps(doc, id, k, css);
    if (!el || !isFree(doc.nodes[id])) return ops;
    const rect = elementRect(el);
    const box = layoutBox(el);
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    ops.push(
      styleOp(
        env.store,
        id,
        {
          left: round(box.left + (cx - anchor.x) * (k - 1) - (box.width * (k - 1)) / 2),
          top: round(box.top + (cy - anchor.y) * (k - 1) - (box.height * (k - 1)) / 2),
        },
        ["right", "bottom"],
      ),
    );
    return ops;
  });
}

export function scaleGesture(
  env: GestureEnv,
  ids: readonly string[],
  handle: Handle,
  start: Point,
): Gesture | null {
  const items = ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el
      ? [
          {
            id,
            el,
            rect: elementRect(el),
            own: env.frame.defaultView!.getComputedStyle(el).transform,
            restore: inline(el),
          },
        ]
      : [];
  });
  if (items.length === 0) return null;
  const bounds = union(items.map((i) => i.rect));
  const free = items.every((i) => isFree(env.store.getState().doc.nodes[i.id]));
  let k = 1;
  let anchor = anchorOf(bounds, handle, false);
  const restore = () => {
    for (const i of items) i.restore();
  };
  return {
    move(p, mods) {
      // What is in a flow keeps its place: it can only grow away from its start.
      anchor = free ? anchorOf(bounds, handle, mods.altKey) : { x: bounds.x, y: bounds.y };
      const reach = { x: start.x - anchor.x, y: start.y - anchor.y };
      const length = reach.x * reach.x + reach.y * reach.y;
      const along =
        length < 1 ? 1 : ((p.x - anchor.x) * reach.x + (p.y - anchor.y) * reach.y) / length;
      if (mods.typed) {
        const width = typedNumber(mods.typed, bounds.w);
        k = width && bounds.w > 0 ? width / bounds.w : 1;
      } else k = along;
      k = Math.min(50, Math.max(0.02, mods.shiftKey ? Math.round(k * 10) / 10 : k));
      for (const i of items) {
        const x = (i.rect.x + i.rect.w / 2 - anchor.x) * (k - 1);
        const y = (i.rect.y + i.rect.h / 2 - anchor.y) * (k - 1);
        i.el.style.transform = `translate(${x}px, ${y}px) scale(${k}) ${i.own === "none" ? "" : i.own}`;
      }
      return {
        lines: NO_LINES,
        label:
          mods.typed || `${round(k * 100)}%  ·  ${round(bounds.w * k)} × ${round(bounds.h * k)}`,
      };
    },
    end() {
      restore();
      if (Math.abs(k - 1) < 0.002) return;
      run(env.store, scaleTo(env, ids, k, anchor), "Scale");
    },
    cancel: restore,
  };
}

/** Scales the selection from the options bar, around its centre. */
export function scaleBy(env: GestureEnv, ids: readonly string[], k: number): void {
  const bounds = union(
    ids.flatMap((id) => {
      const el = nodeElement(env.frame, id);
      return el ? [elementRect(el)] : [];
    }),
  );
  const centre = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
  run(env.store, scaleTo(env, ids, k, centre), "Scale");
}

// ── repeat ────────────────────────────────────────────────────────────────────

/** Copies as far as the handle is pulled. Typing "4" or "4x3" sets how many. */
export function repeatGesture(
  env: GestureEnv,
  ids: readonly string[],
  handle: "e" | "s" | "se",
  start: Point,
): Gesture | null {
  const { doc } = env.store.getState();
  const bounds = union(
    ids.flatMap((id) => {
      const el = nodeElement(env.frame, id);
      return el ? [elementRect(el)] : [];
    }),
  );
  if (bounds.w < 1 || bounds.h < 1) return null;
  const free = ids.every((id) => isFree(doc.nodes[id]));
  const { gap } = toolState.getState().repeat ?? { gap: 24 };
  let columns = 1;
  let rows = 1;
  return {
    move(p, mods) {
      const count = (by: number, size: number) => {
        const n = Math.round(Math.abs(by) / Math.max(1, size + gap));
        return (n + 1) * (by < 0 && free ? -1 : 1);
      };
      columns = handle === "s" ? 1 : count(p.x - start.x, bounds.w);
      rows = handle === "e" ? 1 : count(p.y - start.y, bounds.h);
      if (mods.typed) {
        const [a, b] = typedPair(mods.typed, [columns, rows]);
        const whole = (n: number | null) => Math.max(1, round(n ?? 1));
        if (handle === "s") [columns, rows] = [1, whole(a)];
        else [columns, rows] = [whole(a), handle === "e" ? 1 : whole(b)];
      }
      if (!free) [columns, rows] = [Math.max(Math.abs(columns), Math.abs(rows)), 1];
      const cap = (n: number, by: number) =>
        Math.sign(n) * Math.min(Math.abs(n), Math.max(1, Math.floor(MAX_COPIES / Math.abs(by))));
      columns = cap(columns, 1);
      rows = cap(rows, columns);
      const ghosts: Rect[] = [];
      for (let r = 0; r < Math.abs(rows); r++) {
        for (let c = 0; c < Math.abs(columns); c++) {
          if (r === 0 && c === 0) continue;
          ghosts.push({
            ...bounds,
            x: bounds.x + Math.sign(columns) * c * (bounds.w + gap),
            y: bounds.y + Math.sign(rows) * r * (bounds.h + gap),
          });
        }
      }
      return {
        lines: NO_LINES,
        ghosts: free ? ghosts : [],
        label:
          mods.typed ||
          (free ? `${Math.abs(columns)} × ${Math.abs(rows)}` : `${Math.abs(columns)}`),
      };
    },
    end() {
      if (repeatNodes(env.store, ids, { columns, rows, gap })) {
        toolState.setState({ repeat: null });
      }
    },
    cancel() {},
  };
}
