/** The guided view of a page: its sections as they look, in order. */
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { MenuTrigger, Popover, Button as RacButton } from "react-aria-components";
import { moveNode } from "../commands.ts";
import { ElementPreview } from "../inspector/ElementPreview.tsx";
import { nodeLabel } from "../node-meta.tsx";
import { viewRootId } from "../selection.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { RowMenu } from "./LayerTree.tsx";

const NOTHING = {};
const DRAG = "application/x-rune-section";

export function SectionOutline({ onRename }: { onRename: () => void }) {
  const store = useEditorStore();
  const root = useEditor(viewRootId);
  const nodes = useEditor((s) => s.doc.nodes);
  const selected = useEditor((s) => s.selected);
  const [dragged, setDragged] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const ids = nodes[root]?.children ?? [];
  if (ids.length === 0) return <p className="hint">Empty page</p>;
  return (
    <ul className="sections" aria-label="Sections of this page">
      {ids.map((id, index) => {
        const node = nodes[id];
        if (!node) return null;
        const label = nodeLabel(node, "guided");
        const openMenu = (open: boolean) => {
          if (open && !store.getState().selected.includes(id)) store.getState().select(id);
          setMenu(open ? id : null);
        };
        return (
          // biome-ignore lint/a11y/noNoninteractiveElementInteractions: order also changes with Alt+arrows
          <li
            key={id}
            draggable
            data-dragged={dragged === id ? "" : undefined}
            data-hidden-node={node.hidden ? "" : undefined}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG, id);
              setDragged(id);
            }}
            onDragEnd={() => setDragged(null)}
            onDragOver={(e) => dragged && e.preventDefault()}
            onDrop={(e) => {
              if (!dragged) return;
              e.preventDefault();
              if (dragged !== id) moveNode(store, { nodeId: dragged, parentId: root, index });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              openMenu(true);
            }}
          >
            <button
              type="button"
              className="sections-item"
              aria-pressed={selected.includes(id)}
              onClick={() => store.getState().select(id)}
            >
              <ElementPreview nodeId={id} look={NOTHING} height={150} settle={700} proportional />
              <span>{label}</span>
            </button>
            <MenuTrigger isOpen={menu === id} onOpenChange={openMenu}>
              <RacButton className="tree-more" aria-label={`Actions for ${label}`}>
                <MoreHorizontal size={14} aria-hidden />
              </RacButton>
              <Popover placement="bottom end" offset={4}>
                <RowMenu id={id} onRename={onRename} />
              </Popover>
            </MenuTrigger>
          </li>
        );
      })}
    </ul>
  );
}
