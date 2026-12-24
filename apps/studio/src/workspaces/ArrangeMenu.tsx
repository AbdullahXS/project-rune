/** Moves and hides the side panels, for this kind of work. */
import { Columns3Cog, type LucideIcon, PanelLeft, PanelRight, RotateCcw } from "lucide-react";
import { Button as RacButton, Separator, Tooltip, TooltipTrigger } from "react-aria-components";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import type { EditorStore } from "../store/editor-store.ts";
import { Menu, MenuItem } from "../ui/primitives.tsx";
import {
  arrange,
  arrangementOf,
  type PanelId,
  resetArrangement,
  useArrangement,
} from "./arrangement.ts";
import { workspaceOf } from "./registry.ts";
import { setupOf } from "./setup.ts";

interface PanelMove {
  id: string;
  label: string;
  icon: LucideIcon;
  run(): void;
}

/** What each side panel is called in this workspace. */
export const panelNames = (workspace: string): Record<PanelId, string> => ({
  left: setupOf(workspace).page.many,
  right: "Inspector",
});

/** Puts either panel on the other side. Also in the Window menu. */
export function panelMoves(store: EditorStore): PanelMove[] {
  const workspace = workspaceOf(store.getState().doc).id;
  const { side } = arrangementOf(workspace);
  const name = panelNames(workspace);
  return (["left", "right"] as const).map((panel) => {
    const to = side[panel] === "left" ? "right" : "left";
    return {
      id: `move-${panel}`,
      label: `${name[panel]} on the ${to}`,
      icon: to === "right" ? PanelRight : PanelLeft,
      run: () => arrange(workspace, { side: { ...side, [panel]: to } }),
    };
  });
}

export function ArrangeMenu() {
  const store = useEditorStore();
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const hidden = useEditor((s) => s.hidden);
  // Read again whenever a panel has moved.
  useArrangement(workspace);
  const name = panelNames(workspace);
  return (
    <span className="ws-arrange">
      <Menu
        trigger={
          <TooltipTrigger delay={400} closeDelay={0}>
            <RacButton className="btn btn-icon" aria-label="Arrange panels">
              <Columns3Cog size={18} strokeWidth={1.5} aria-hidden />
            </RacButton>
            <Tooltip className="tooltip" offset={6}>
              Arrange panels
            </Tooltip>
          </TooltipTrigger>
        }
      >
        {panelMoves(store).map((m) => (
          <MenuItem key={m.id} id={m.id} icon={m.icon} onAction={m.run}>
            {m.label}
          </MenuItem>
        ))}
        <Separator className="menu-line" />
        {(["left", "right"] as const).map((panel) => (
          <MenuItem
            key={panel}
            id={`hide-${panel}`}
            onAction={() => store.getState().togglePanel(panel)}
          >
            {`${hidden[panel] ? "Show" : "Hide"} ${name[panel].toLowerCase()}`}
          </MenuItem>
        ))}
        <Separator className="menu-line" />
        <MenuItem id="reset" icon={RotateCcw} onAction={() => resetArrangement(workspace)}>
          Reset
        </MenuItem>
      </Menu>
    </span>
  );
}
