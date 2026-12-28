/** Which way a text runs: by its first letter, from the left or from the right. */
import { inheritedDirection } from "@rune/compiler";
import type { Operation, RuneNode, StyleProps } from "@rune/document";
import { Pilcrow, PilcrowLeft, PilcrowRight } from "lucide-react";
import { run } from "../commands.ts";
import { IconChoice } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";

export const DIRECTIONS = [
  { id: "auto", label: "Automatic", icon: Pilcrow },
  { id: "ltr", label: "Left to right", icon: PilcrowRight },
  { id: "rtl", label: "Right to left", icon: PilcrowLeft },
] as const;
type Direction = (typeof DIRECTIONS)[number]["id"];

export function DirectionChoice({ nodes }: { nodes: readonly RuneNode[] }) {
  const store = useEditorStore();
  const value = useEditor((s) => {
    const all = nodes.map((n) => {
      const node = s.doc.nodes[n.id] ?? n;
      return node.style.base.direction ?? inheritedDirection(s.doc, node) ?? "auto";
    });
    return all.every((v) => v === all[0]) ? (all[0] as Direction) : null;
  });
  const set = (direction: Direction) =>
    run(
      store,
      nodes.map(
        (n): Operation => ({
          type: "node.updateStyle",
          // One direction for every screen size: it belongs to the words.
          params: { nodeId: n.id, target: "base", set: { direction } as StyleProps },
        }),
      ),
      "Text direction",
    );
  return <IconChoice label="Direction" value={value} options={DIRECTIONS} onChange={set} />;
}
