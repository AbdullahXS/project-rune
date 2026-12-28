/** Which modes of the design system hold for a page or an element. */
import type { RuneNode } from "@rune/document";
import { PanelSection } from "../controls/index.tsx";
import { useEditor } from "../store-context.tsx";
import { op, Setting, useRun, WordChoice } from "./bits.tsx";

const INHERIT = "-";

export function ModeSettings({ nodes }: { nodes: readonly RuneNode[] }) {
  const groups = useEditor((s) => s.doc.modeGroups);
  const run = useRun();
  const page = nodes[0]?.type === "root";
  return Object.values(groups ?? {}).map((group) => {
    const chosen = new Set(nodes.map((n) => n.modes?.[group.id] ?? INHERIT));
    const base = group.modes[0]?.id ?? INHERIT;
    const [only] = chosen;
    // Above a page there is only the design system, which is the first mode.
    const value = chosen.size > 1 ? null : page && only === INHERIT ? base : (only ?? null);
    return (
      <Setting key={group.id} label={group.name}>
        <WordChoice
          label={group.name}
          value={value}
          options={[
            ...(page ? [] : [{ value: INHERIT, label: "Auto" }]),
            ...group.modes.map((m) => ({ value: m.id, label: m.name })),
          ]}
          onChange={(next) =>
            run(
              nodes.map((n) =>
                op("node.setMode", {
                  nodeId: n.id,
                  groupId: group.id,
                  modeId: next === INHERIT || (page && next === base) ? null : next,
                }),
              ),
              "Change mode",
            )
          }
        />
      </Setting>
    );
  });
}

export function ModeSection({ nodes }: { nodes: readonly RuneNode[] }) {
  const any = useEditor((s) => s.doc.modeGroups !== undefined);
  return any ? (
    <PanelSection id="modes" title="Modes">
      <ModeSettings nodes={nodes} />
    </PanelSection>
  ) : null;
}

export default function OneMode({ node }: { node: RuneNode }) {
  return <ModeSection nodes={[node]} />;
}
