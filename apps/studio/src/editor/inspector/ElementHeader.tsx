/** What is selected: its kind, its name, lock, hide, and everything that can be done with it. */
import type { RuneNode } from "@rune/document";
import { Columns2, Ellipsis, Eye, EyeOff, ListChecks, Lock, Unlock } from "lucide-react";
import { useEffect, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { IconToggle } from "../controls/index.tsx";
import { nodeActions } from "../node-actions.ts";
import { NODE_ICON, nodeLabel, typeLabel } from "../node-meta.tsx";
import { useEditorStore } from "../store-context.tsx";
import { hasStyle } from "../style-clipboard.ts";
import { PasteDialog, startPair } from "./LooksBar.tsx";

export function ElementHeader({ nodes }: { nodes: readonly RuneNode[] }) {
  const store = useEditorStore();
  const node = nodes[0]!;
  const single = nodes.length === 1;
  const Icon = NODE_ICON[node.type];
  const kind = typeLabel(node.type, "guided");
  const [pasting, setPasting] = useState(false);
  const locked = nodes.every((n) => n.locked);
  const hidden = nodes.every((n) => n.hidden);
  const all = (type: "node.setLocked" | "node.setHidden", params: object, label: string) =>
    run(
      store,
      nodes.map((n) => ({ type, params: { nodeId: n.id, ...params } })),
      label,
    );
  return (
    <header className="eh">
      {single ? (
        <>
          <span className="eh-kind" title={kind}>
            <Icon size={16} strokeWidth={1.5} aria-hidden />
            <span className="sr-only">{kind}</span>
          </span>
          <NameField key={node.id} node={node} />
        </>
      ) : (
        <h2 className="eh-title">{nodes.length} elements selected</h2>
      )}
      <IconToggle
        label={locked ? "Unlock" : "Lock"}
        hint="Ctrl+Shift+L"
        icon={locked ? Lock : Unlock}
        isOn={locked}
        onChange={(on) => all("node.setLocked", { locked: on }, on ? "Lock" : "Unlock")}
      />
      <IconToggle
        label={hidden ? "Show" : "Hide"}
        icon={hidden ? EyeOff : Eye}
        isOn={hidden}
        onChange={(on) => all("node.setHidden", { hidden: on }, on ? "Hide" : "Show")}
      />
      <Menu
        trigger={
          <RacButton className="ct-icon" aria-label="Element actions">
            <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
          </RacButton>
        }
      >
        <HeaderItems
          {...(single && { onCompare: () => startPair(node) })}
          onPaste={() => setPasting(true)}
        />
      </Menu>
      {pasting ? <PasteDialog onClose={() => setPasting(false)} /> : null}
    </header>
  );
}

/** Built when the menu opens, so it knows what has been copied. */
function HeaderItems({ onCompare, onPaste }: { onCompare?: () => void; onPaste: () => void }) {
  const store = useEditorStore();
  // Order, alignment, lock and hide have their own controls in the panel.
  const actions = nodeActions(store).filter(
    (a) => !a.under && !["hidden", "locked", "flip-x", "flip-y"].includes(a.id),
  );
  return (
    <>
      {onCompare ? (
        <MenuItem id="compare" icon={Columns2} onAction={onCompare}>
          Compare two looks
        </MenuItem>
      ) : null}
      {hasStyle() ? (
        <MenuItem id="paste-parts" icon={ListChecks} onAction={onPaste}>
          Paste properties…
        </MenuItem>
      ) : null}
      {actions.map((a) => (
        <MenuItem
          key={a.id}
          id={a.id}
          icon={a.icon}
          onAction={a.run}
          {...(a.hint ? { hint: a.hint } : {})}
        >
          {a.label}
        </MenuItem>
      ))}
    </>
  );
}

function NameField({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const [draft, setDraft] = useState(node.name ?? "");
  useEffect(() => setDraft(node.name ?? ""), [node.name]);
  return (
    <input
      className="eh-name"
      aria-label="Name"
      value={draft}
      maxLength={120}
      placeholder={nodeLabel({ ...node, name: undefined } as unknown as RuneNode, "guided")}
      onChange={(e) => {
        setDraft(e.target.value);
        run(
          store,
          [
            {
              type: "node.rename",
              params: { nodeId: node.id, name: e.target.value.trim() || null },
            },
          ],
          "Rename",
          `name:${node.id}`,
        );
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
    />
  );
}
