/** Commands behind the canvas menus and keys that are more than one operation. */
import {
  createId,
  type Operation,
  type RuneDocument,
  type RuneNode,
  resolveToken,
  type StyleProps,
} from "@rune/document";
import { listPaints } from "@rune/graphics";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run, styleOp, styleTarget, targetsOf } from "../commands.ts";
import { union } from "../geometry/rect.ts";
import { rowOf } from "../geometry/spacing.ts";
import { addLayout, removeLayout } from "../inspector/layout-commands.ts";
import { flipOnScreen } from "../picture/picture-model.ts";
import { isFree, viewRootId } from "../selection.ts";
import { vectorOf } from "./shape-ops.ts";

// ── flip ──────────────────────────────────────────────────────────────────────

/** Mirrors every selected element; several free ones also trade places. */
export function flipSelection(store: EditorStore, axis: "x" | "y"): void {
  const { doc } = store.getState();
  const bridge = getBridge(store);
  const ids = targetsOf(store);
  const free = ids.length > 1 && ids.every((id) => isFree(doc.nodes[id]));
  const rects = new Map(
    ids.flatMap((id) => {
      const rect = bridge?.rect(id);
      return rect ? [[id, rect] as const] : [];
    }),
  );
  const bounds = union([...rects.values()]);
  const ops = ids.flatMap((id): Operation[] => {
    const node = doc.nodes[id];
    if (!node) return [];
    const out: Operation[] = [];
    if (node.type === "image") {
      const flip = flipOnScreen(
        node.props.flip,
        node.props.turn,
        axis === "x" ? "horizontal" : "vertical",
      );
      out.push({
        type: "node.updateProps",
        params: { nodeId: id, ...(flip ? { props: { flip } } : { unset: ["flip"] }) },
      });
    } else {
      const now = { ...node.style.base.transform, ...node.style[styleTarget(store)]?.transform };
      const key = axis === "x" ? "flipX" : "flipY";
      const { [key]: was, ...rest } = now;
      out.push(styleOp(store, id, { transform: was ? rest : { ...rest, [key]: true } }));
    }
    const rect = rects.get(id);
    const box = free ? bridge?.box(id) : null;
    if (rect && box) {
      const mirrored =
        axis === "x"
          ? { left: Math.round(box.left + 2 * bounds.x + bounds.w - rect.w - 2 * rect.x) }
          : { top: Math.round(box.top + 2 * bounds.y + bounds.h - rect.h - 2 * rect.y) };
      out.push(styleOp(store, id, mirrored));
    }
    return out;
  });
  run(store, ops, "Flip");
}

// ── select the same ───────────────────────────────────────────────────────────

export type Trait = "type" | "fill" | "stroke" | "font" | "size";

/** What an element looks like in one respect, as text that can be compared. */
export function traitOf(doc: RuneDocument, node: RuneNode, trait: Trait): string | null {
  if (trait === "type") return node.type;
  const style: StyleProps = node.style.base;
  const words = ["text", "heading", "link"].includes(node.type);
  if (trait === "fill" || trait === "stroke") {
    const asset = vectorOf(doc, node.id);
    if (asset) {
      const use = listPaints(asset).find((p) => (trait === "fill" ? p.fills : p.strokes).length);
      return use ? JSON.stringify(use.paint) : null;
    }
    const value =
      trait === "stroke"
        ? style.borderWidth
          ? style.borderColor
          : undefined
        : words
          ? style.color
          : style.backgroundColor;
    return value === undefined || value === "transparent" ? null : JSON.stringify(value);
  }
  if (!words && node.type !== "button") return null;
  const token = style.textStyle
    ? (resolveToken(doc.dna, style.textStyle.token) as { font?: string; size?: number } | undefined)
    : undefined;
  if (trait === "font") return style.fontFamily?.token ?? (token?.font ? `font.${token.font}` : "");
  return String(style.fontSize ?? token?.size ?? "");
}

export function selectSame(store: EditorStore, trait: Trait): void {
  const state = store.getState();
  const { doc, selection } = state;
  const node = selection ? doc.nodes[selection] : undefined;
  const want = node && traitOf(doc, node, trait);
  if (want === null || want === undefined) return;
  const found: string[] = [];
  const visit = (id: string) => {
    const at = doc.nodes[id];
    if (!at || at.hidden || at.locked) return;
    if (at.parentId !== null && traitOf(doc, at, trait) === want) found.push(id);
    if (at.type !== "instance") at.children.forEach(visit);
  };
  visit(viewRootId(state));
  // The one that was selected stays the main one.
  state.selectMany([...found.filter((id) => id !== selection), selection!]);
}

// ── auto layout ───────────────────────────────────────────────────────────────

const LOOSE = ["position", "left", "top", "right", "bottom", "pin"];

export const hasAutoLayout = (node: RuneNode | undefined): boolean =>
  node?.style.base.display === "flex" || node?.style.base.display === "grid";

/** One container with something in it, or elements that share a parent. */
export function canAutoLayout(doc: RuneDocument, ids: readonly string[]): boolean {
  const first = doc.nodes[ids[0] ?? ""];
  if (!first?.parentId) return false;
  if (ids.length === 1) {
    return (first.type === "frame" || first.type === "section") && first.children.length > 0;
  }
  return ids.every(
    (id) => doc.nodes[id]?.parentId === first.parentId && doc.nodes[id]?.type !== "section",
  );
}

/** Lines elements up in a row or column that keeps its spacing. Direction and gap are measured. */
export function autoLayout(store: EditorStore): void {
  const state = store.getState();
  const { doc } = state;
  const ids = targetsOf(store);
  if (!canAutoLayout(doc, ids)) return;
  const bridge = getBridge(store);
  const single = ids.length === 1 ? doc.nodes[ids[0]!] : undefined;
  if (single) {
    if (hasAutoLayout(single)) removeLayout(store, single);
    else addLayout(store, single);
    return;
  }
  const parentId = doc.nodes[ids[0]!]!.parentId!;
  const measured = ids.map((id) => ({ id, rect: bridge?.rect(id) ?? { x: 0, y: 0, w: 0, h: 0 } }));
  const rects = measured.map((m) => m.rect);
  const row = rowOf(rects);
  const bounds = union(rects);
  const axis = row?.axis ?? (bounds.w > bounds.h ? "x" : "y");
  const order = [...measured].sort((a, b) => a.rect[axis] - b.rect[axis]).map((m) => m.id);
  const gap = Math.max(0, Math.round(row ? (row.gap ?? row.gaps[0]!.length) : 16));
  const layout = {
    display: "flex",
    flexDirection: axis === "x" ? "row" : "column",
    gap,
    alignItems: axis === "x" ? "center" : "flex-start",
  };
  const settle = (id: string): Operation => ({
    type: "node.updateStyle",
    params: { nodeId: id, target: "base", unset: LOOSE },
  });
  const free = ids.every((id) => isFree(doc.nodes[id]));
  const boxes = ids.flatMap((id) => bridge?.box(id) ?? []);
  const place = free && {
    position: "absolute",
    left: Math.round(Math.min(...boxes.map((b) => b.left))),
    top: Math.round(Math.min(...boxes.map((b) => b.top))),
  };
  const frameId = createId("n");
  const index = Math.min(...ids.map((id) => doc.nodes[parentId]!.children.indexOf(id)));
  const ok = run(
    store,
    [
      {
        type: "node.insert",
        params: {
          parentId,
          index,
          node: { id: frameId, type: "frame", style: { base: { ...place, ...layout } } },
        },
      },
      ...(free ? order : ids).map((nodeId, i) => ({
        type: "node.move",
        params: { nodeId, parentId: frameId, index: i },
      })),
      ...(free ? ids.map(settle) : []),
    ],
    "Auto layout",
  );
  if (ok) state.select(frameId);
}

// ── size ──────────────────────────────────────────────────────────────────────

/** Lets the content decide the width or height again. */
export function fitToContent(store: EditorStore, ids: readonly string[], sides: string[]): void {
  run(
    store,
    ids.map((id) => styleOp(store, id, {}, sides)),
    "Fit to content",
  );
}
