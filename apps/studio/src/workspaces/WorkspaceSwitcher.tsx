/** Changes what kind of work the project is set up for. The content stays as it is. */
import { ChevronDown, type LucideIcon } from "lucide-react";
import { useState } from "react";
import {
  Header,
  MenuSection,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
} from "react-aria-components";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { MenuItem } from "../ui/primitives.tsx";
import { GROUPS, WORKSPACES, workspaceOf } from "./registry.ts";
import { switchWorkspace } from "./switching.ts";
import { WorkspaceMark } from "./WorkspaceMark.tsx";
import "./switcher.css";

/** The drawings as menu icons, made once. */
const ICONS = new Map(
  WORKSPACES.map((w) => [
    w.id,
    (() => <WorkspaceMark id={w.id} size={24} />) as unknown as LucideIcon,
  ]),
);

export function WorkspaceSwitcher() {
  const store = useEditorStore();
  const current = useEditor((s) => workspaceOf(s.doc));
  const [problem, setProblem] = useState<string | null>(null);
  const id = current.id as (typeof WORKSPACES)[number]["id"];
  return (
    <>
      <MenuTrigger>
        <RacButton className="btn btn-ghost ws-switch" aria-label={`Workspace: ${current.label}`}>
          <WorkspaceMark id={id} size={22} />
          <span className="ws-switch-name">{current.label}</span>
          <ChevronDown size={12} aria-hidden />
        </RacButton>
        <Popover placement="bottom start" offset={4}>
          <RacMenu
            className="menu ws-menu"
            aria-label="Workspace"
            selectionMode="single"
            selectedKeys={[id]}
            onAction={(key) => {
              setProblem(null);
              switchWorkspace(store, String(key)).then(setProblem, (error) =>
                setProblem(error instanceof Error ? error.message : "It could not be switched."),
              );
            }}
          >
            {GROUPS.map((group) => (
              <MenuSection key={group.id}>
                <Header>{group.label}</Header>
                {WORKSPACES.filter((w) => w.group === group.id).map((w) => (
                  <MenuItem key={w.id} id={w.id} icon={ICONS.get(w.id) as LucideIcon}>
                    {w.label}
                  </MenuItem>
                ))}
              </MenuSection>
            ))}
          </RacMenu>
        </Popover>
      </MenuTrigger>
      {problem ? (
        <span className="field-error" role="alert">
          {problem}
        </span>
      ) : null}
    </>
  );
}
