/** Copies on the canvas: "again" for Ctrl+D, and rows or grids of one selection. */
import { createId, type Operation } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run, styleOp } from "../commands.ts";
import { union } from "../geometry/rect.ts";
import { isFree } from "../selection.ts";
import type { Repeat } from "./tool-state.ts";

export const MAX_COPIES = 200;

let last: { from: readonly string[]; to: readonly string[] } | null = null;

/** Remembers a copy, so that the next Ctrl+D carries on with the same distance. */
export function rememberCopy(from: readonly string[], to: readonly string[]): void {
  last = { from, to };
}

/** How far the last copies stand from what they were copied from, if they are still selected. */
export function lastOffset(
  store: EditorStore,
  ids: readonly string[],
): { left: number; top: number } | null {
  if (!last || last.to.length !== ids.length || !ids.every((id) => last!.to.includes(id))) {
    return null;
  }
  const { doc } = store.getState();
  const a = doc.nodes[last.from[0]!]?.style.base;
  const b = doc.nodes[last.to[0]!]?.style.base;
  const numbers = [a?.left, a?.top, b?.left, b?.top];
  if (!numbers.every((n) => typeof n === "number")) return null;
  const [ax, ay, bx, by] = numbers as number[];
  const offset = { left: bx! - ax!, top: by! - ay! };
  return offset.left === 0 && offset.top === 0 ? null : offset;
}

/** Ctrl+D. A copy that was moved is followed by one at the same distance again. */
export function duplicateAgain(store: EditorStore, ids: readonly string[]): boolean {
  const { doc } = store.getState();
  const offset = lastOffset(store, ids) ?? { left: 16, top: 16 };
  const from = ids.filter((id) => doc.nodes[id]?.parentId);
  const copies = from.map(() => createId("n"));
  const ops = from.flatMap((id, i): Operation[] => {
    const node = doc.nodes[id]!;
    const newId = copies[i]!;
    const { left, top } = node.style.base;
    return [
      { type: "node.duplicate", params: { nodeId: id, newId } },
      // Free copies are offset so they do not hide the original.
      ...(isFree(node) && typeof left === "number" && typeof top === "number"
        ? [styleOp(store, newId, { left: left + offset.left, top: top + offset.top })]
        : []),
    ];
  });
  if (!run(store, ops, "Duplicate")) return false;
  rememberCopy(from, copies);
  store.getState().selectMany(copies);
  return true;
}

/** Turns the selection into a row, column or grid of itself, as one step. */
export function repeatNodes(store: EditorStore, ids: readonly string[], repeat: Repeat): boolean {
  const { doc } = store.getState();
  const bridge = getBridge(store);
  const free = ids.every((id) => isFree(doc.nodes[id]));
  const columns = Math.max(1, Math.abs(repeat.columns));
  const rows = Math.max(1, Math.abs(repeat.rows));
  if (columns * rows < 2 || columns * rows > MAX_COPIES) return false;
  const boxes = new Map(ids.map((id) => [id, bridge?.box(id) ?? null]));
  const bounds = union(ids.flatMap((id) => bridge?.rect(id) ?? []));
  const ops: Operation[] = [];
  const all = [...ids];
  // The first copy ends up nearest to the original, so go backwards: each lands right after it.
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      if (row === 0 && column === 0) continue;
      const dx = Math.sign(repeat.columns) * column * (bounds.w + repeat.gap);
      const dy = Math.sign(repeat.rows) * row * (bounds.h + repeat.gap);
      for (const id of ids) {
        const newId = createId("n");
        const box = boxes.get(id);
        ops.push({ type: "node.duplicate", params: { nodeId: id, newId } });
        if (free && box) {
          ops.push(
            styleOp(
              store,
              newId,
              {
                left: Math.round(box.left + dx),
                top: Math.round(box.top + dy),
              },
              ["right", "bottom"],
            ),
          );
        }
        all.push(newId);
      }
    }
  }
  if (!run(store, ops, "Repeat")) return false;
  store.getState().selectMany(all);
  return true;
}
