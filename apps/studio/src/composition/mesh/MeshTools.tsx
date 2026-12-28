import {
  ArrowUpFromLine,
  Ellipsis,
  type LucideIcon,
  Move3d,
  Rotate3d,
  Scaling,
  Slash,
  Square,
  SquareDot,
  SquareSplitVertical,
  SquareSquare,
  Squircle,
} from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { useStore } from "zustand";
import { Button, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { NamedTool } from "../scene/SceneTools.tsx";
import { type MeshCommand, MODES, runCommand, setMode } from "./commands.ts";
import { editMesh, type MeshTool, meshState, runStep, separatePicked } from "./state.ts";
import type { Step } from "./steps.ts";

/** The tools of a mesh being edited, in the place of those for whole objects. */

const TOOLS: readonly [MeshTool, LucideIcon, string, string][] = [
  ["move", Move3d, "Move", "W"],
  ["turn", Rotate3d, "Rotate", "E"],
  ["scale", Scaling, "Scale", "R"],
  ["extrude", ArrowUpFromLine, "Extrude", "X"],
  ["inset", SquareSquare, "Inset", "I"],
  ["bevel", Squircle, "Bevel", "B"],
  ["loop", SquareSplitVertical, "Loop cut", "C"],
];
const MODE_ICONS = { point: SquareDot, edge: Slash, face: Square } as const;

/** Steps that need no drag. */
const STEPS: readonly [Step, string, string?][] = [
  [{ kind: "bridge", segments: 1, twist: 0 }, "Bridge"],
  [{ kind: "fill" }, "Fill", "F"],
  [{ kind: "merge" }, "Merge", "M"],
  [{ kind: "subdivide" }, "Subdivide"],
  [{ kind: "flip" }, "Turn faces over"],
  [{ kind: "dissolve" }, "Dissolve", "Shift+Del"],
  [{ kind: "delete" }, "Delete", "Del"],
];
const PICKS: readonly [MeshCommand, string, string?][] = [
  ["all", "Everything", "Ctrl+A"],
  ["invert", "The rest", "Ctrl+I"],
  ["connected", "Connected", "L"],
  ["line", "Edge loop"],
  ["ring", "Edge ring"],
  ["grow", "More", "Ctrl++"],
  ["shrink", "Less", "Ctrl+-"],
];

export function MeshTools() {
  const session = useSession();
  const store = meshState(session);
  const tool = useStore(store, (s) => s.tool);
  const mode = useStore(store, (s) => s.picked.mode);
  return (
    <div className="scene-tools" role="toolbar" aria-label="Mesh">
      <Segmented
        label="Pick"
        value={mode}
        onChange={(m) => setMode(session, m)}
        options={MODES.map(([id, label]) => ({ id, label, icon: MODE_ICONS[id] }))}
      />
      <span className="scene-gap" />
      {TOOLS.map(([id, icon, label, shortcut]) => (
        <NamedTool
          key={id}
          icon={icon}
          label={label}
          hint={shortcut}
          on={tool === id}
          onPress={() => store.setState({ tool: id })}
        />
      ))}
      <Menu
        trigger={
          <RacButton className="btn btn-icon" aria-label="More for the mesh">
            <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
          </RacButton>
        }
      >
        {STEPS.map(([step, label, hint]) => (
          <MenuItem
            key={step.kind}
            id={step.kind}
            {...(hint && { hint })}
            onAction={() => runStep(session, step)}
          >
            {label}
          </MenuItem>
        ))}
        <MenuItem id="separate" onAction={() => separatePicked(session)}>
          Separate
        </MenuItem>
        {PICKS.map(([command, label, hint]) => (
          <MenuItem
            key={command}
            id={command}
            {...(hint && { hint })}
            onAction={() => runCommand(session, command)}
          >
            {`Pick ${label.toLowerCase()}`}
          </MenuItem>
        ))}
      </Menu>
      <Button
        variant="primary"
        className="scene-tool"
        aria-keyshortcuts="Escape"
        onPress={() => editMesh(session, null)}
      >
        Done
      </Button>
    </div>
  );
}
