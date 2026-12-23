/** Lists and the way a text takes its size. */
import type { Operation, RuneNode, StyleTarget } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import type { StyleCtx } from "../inspector/style-context.tsx";
import { textSession } from "./session.ts";

export type ListKind = "none" | "bullet" | "number";
export type Fit = "width" | "height" | "fixed";

export const listOf = (node: RuneNode): ListKind =>
  node.type === "text" ? (node.props.list ?? "none") : "none";

export function setList(store: EditorStore, nodes: readonly RuneNode[], list: ListKind): void {
  // The element changes from a paragraph to a list, so an edit in it ends first.
  textSession(store).getState().session?.end(true);
  const ops: Operation[] = nodes.flatMap((n) =>
    n.type === "text" && listOf(n) !== list
      ? [
          {
            type: "node.updateProps",
            params: {
              nodeId: n.id,
              props: list === "none" ? {} : { list },
              ...(list === "none" && { unset: ["list"] }),
            },
          },
        ]
      : [],
  );
  run(store, ops, "List");
}

export function fitOf(ctx: StyleCtx): Fit | null {
  if (ctx.mixed("whiteSpace") || ctx.mixed("height") || ctx.mixed("width")) return null;
  const height = ctx.resolve("height").value;
  if (height !== undefined && height !== "auto") return "fixed";
  return ctx.resolve("whiteSpace").value === "nowrap" ? "width" : "height";
}

const round = (n: number) => Math.round(n * 100) / 100;

export function setFit(
  store: EditorStore,
  nodes: readonly RuneNode[],
  target: StyleTarget,
  fit: Fit,
): void {
  const bridge = getBridge(store);
  const ops: Operation[] = nodes.flatMap((n): Operation[] => {
    const params = { nodeId: n.id, target };
    const type = "node.updateStyle";
    if (fit === "width") {
      return [
        { type, params: { ...params, set: { whiteSpace: "nowrap" }, unset: ["width", "height"] } },
      ];
    }
    const box = bridge?.box(n.id);
    if (!box) return [];
    const wasOne = n.style.base.whiteSpace === "nowrap" || n.style[target]?.whiteSpace === "nowrap";
    const flow = wasOne ? { whiteSpace: "normal" } : {};
    if (fit === "fixed") {
      const set = { ...flow, width: Math.ceil(box.width), height: round(box.height) };
      return [{ type, params: { ...params, set } }];
    }
    // A width the design already gives the text stays.
    const set = { ...flow, ...(wasOne && { width: Math.ceil(box.width) }) };
    return [{ type, params: { ...params, set, unset: ["height"] } }];
  });
  run(store, ops, "Text box");
}
