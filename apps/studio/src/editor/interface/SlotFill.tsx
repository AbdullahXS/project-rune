/** What stands in a slot of one copy: its elements, a way to add more, and the way back. */
import { createId, type PartProperty, partsOf, type RuneNode, slotContents } from "@rune/document";
import { Plus } from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { placeable } from "../components/placeable.ts";
import { type InsertKind, insertNode } from "../insert.ts";
import { NODE_ICON, nodeLabel } from "../node-meta.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { op, Setting, useRun } from "./bits.tsx";

const KINDS: { kind: InsertKind; label: string }[] = [
  { kind: "text", label: "Text" },
  { kind: "button", label: "Button" },
  { kind: "image", label: "Image" },
  { kind: "frame", label: "Frame" },
];

export function SlotFill({
  node,
  property,
}: {
  node: Extract<RuneNode, { type: "instance" }>;
  property: PartProperty;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const mode = useEditor((s) => s.mode);
  const open = useEditor((s) => s.componentId);
  const run = useRun();
  const slot = partsOf(doc, node.props.componentId).find((p) => property.parts.includes(p.id))?.id;
  // Not every variant has the slot.
  if (!slot) return null;
  const { name } = property;
  const inside = slotContents(doc, node).get(slot) ?? [];
  const last = inside.at(-1);
  const index = last ? node.children.indexOf(last) + 1 : node.children.length;
  const components = placeable(doc, new Set(open ? [open] : []));

  const addComponent = (componentId: string) => {
    const id = createId("n");
    const spec = { type: "instance", id, fills: slot, props: { componentId } };
    const problem = run(
      [op("node.insert", { parentId: node.id, index, node: spec })],
      `Fill ${name}`,
    );
    if (!problem) store.getState().select(id);
  };

  return (
    <Setting
      label={name}
      onReset={
        inside.length > 0 &&
        (() =>
          run(
            inside.map((nodeId) => op("node.delete", { nodeId })),
            `Reset ${name}`,
          ))
      }
    >
      {inside.length > 0 ? (
        <ul className="nf-list nf-slot" aria-label={`In ${name}`}>
          {inside.map((id) => {
            const child = doc.nodes[id];
            if (!child) return null;
            const Icon = NODE_ICON[child.type];
            // As the layer list has it: a component by its name.
            const component =
              child.type === "instance" && doc.components?.[child.props.componentId]?.name;
            return (
              <li key={id}>
                <RacButton className="list-item" onPress={() => store.getState().select(id)}>
                  <Icon size={14} strokeWidth={1.5} aria-hidden />
                  <span className="truncate">
                    {child.name || component || nodeLabel(child, mode)}
                  </span>
                </RacButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="nf-note">As in the component</span>
      )}
      <Menu
        trigger={
          <RacButton className="ct-icon" aria-label={`Add to ${name}`}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
          </RacButton>
        }
      >
        {[
          ...KINDS.map(({ kind, label }) => (
            <MenuItem
              key={kind}
              id={kind}
              onAction={() =>
                insertNode(store, kind, {
                  containerId: node.id,
                  index,
                  fills: slot,
                  at: { x: 0, y: 0 },
                })
              }
            >
              {label}
            </MenuItem>
          )),
          ...components.map((c) => (
            <MenuItem key={c.value} id={c.value} onAction={() => addComponent(c.value)}>
              {c.group ? `${c.group}: ${c.label}` : c.label}
            </MenuItem>
          )),
        ]}
      </Menu>
    </Setting>
  );
}
