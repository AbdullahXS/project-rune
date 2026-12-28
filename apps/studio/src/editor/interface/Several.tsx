/** For several selected elements at once. */
import type { RuneNode } from "@rune/document";
import { InstanceProperties } from "./InstanceProperties.tsx";
import { ModeSection } from "./ModeChoice.tsx";

const HOLDS_MODES = new Set(["section", "frame", "instance"]);

export default function Several({ nodes }: { nodes: readonly RuneNode[] }) {
  return (
    <>
      <InstanceProperties nodes={nodes} />
      {nodes.every((n) => HOLDS_MODES.has(n.type)) ? <ModeSection nodes={nodes} /> : null}
    </>
  );
}
