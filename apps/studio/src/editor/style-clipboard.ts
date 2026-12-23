/** Copy one element's look and give it to others, every screen size and the hover state included. */
import { type Operation, STYLE_TARGETS, type StyleSet } from "@rune/document";
import type { EditorStore } from "../store/editor-store.ts";
import { run, targetsOf } from "./commands.ts";

let copied: StyleSet | null = null;

export const hasStyle = (): boolean => copied !== null;
export const copiedStyle = (): StyleSet | null => copied;

export function copyStyle(store: EditorStore): void {
  const { doc, selection } = store.getState();
  const node = selection ? doc.nodes[selection] : undefined;
  if (node) copied = structuredClone(node.style);
}

export function pasteStyle(store: EditorStore): void {
  const source = copied;
  if (!source) return;
  const { doc } = store.getState();
  const ops = targetsOf(store).flatMap((nodeId): Operation[] =>
    STYLE_TARGETS.flatMap((target): Operation[] => {
      const set = source[target] ?? {};
      const unset = Object.keys(doc.nodes[nodeId]?.style[target] ?? {}).filter((k) => !(k in set));
      if (Object.keys(set).length === 0 && unset.length === 0) return [];
      return [
        {
          type: "node.updateStyle",
          params: { nodeId, target, set, ...(unset.length > 0 && { unset }) },
        } as Operation,
      ];
    }),
  );
  run(store, ops, "Paste style");
}
