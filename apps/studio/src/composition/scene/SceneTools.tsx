import type { LayerOf } from "@rune/document";
import {
  Axis3d,
  Box,
  Boxes,
  Camera,
  Circle,
  Cone,
  Cylinder,
  Frame,
  Grid3x3,
  Lightbulb,
  type LucideIcon,
  Magnet,
  MousePointer2,
  Move3d,
  Orbit,
  PenTool,
  Pill,
  Plus,
  RectangleHorizontal,
  Rotate3d,
  Scaling,
  Torus,
  Type,
  Video,
  Waypoints,
} from "lucide-react";
import { memo, useState } from "react";
import {
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  SubmenuTrigger,
} from "react-aria-components";
import { Button, IconButton, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { sceneOf } from "./bind.ts";
import { LIGHT_NAMES, LIGHTS, SHAPE_NAMES, SHAPES, type ShapeKind } from "./build.ts";
import { cameraToView, lookAt, toggleFree } from "./look.ts";
import { orbitIn } from "./orbit.ts";
import { insert3d, SceneFileDialog } from "./SceneInsert.tsx";
import { ViewAxes } from "./ViewAxes.tsx";
import "./stage.css";

const TOOLS = [
  ["select", MousePointer2, "Select", "Q"],
  ["move", Move3d, "Move", "W"],
  ["rotate", Rotate3d, "Rotate", "E"],
  ["scale", Scaling, "Scale", "R"],
] as const;

const SHAPE_ICONS: Record<ShapeKind, LucideIcon> = {
  box: Box,
  sphere: Circle,
  cylinder: Cylinder,
  cone: Cone,
  torus: Torus,
  capsule: Pill,
};

/** A button with its name in words, for what is needed all the time. */
export function NamedTool({
  icon: Icon,
  label,
  hint,
  on,
  onPress,
  isDisabled,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  on?: boolean;
  onPress: () => void;
  isDisabled?: boolean;
}) {
  return (
    <Button
      className="scene-tool"
      {...(on !== undefined && { "aria-pressed": on })}
      {...(hint && { "aria-keyshortcuts": hint })}
      isDisabled={Boolean(isDisabled)}
      onPress={onPress}
    >
      <Icon size={16} strokeWidth={1.5} aria-hidden />
      <span className="scene-tool-name">{label}</span>
      {hint ? (
        <kbd className="scene-tool-key" aria-hidden>
          {hint}
        </kbd>
      ) : null}
    </Button>
  );
}

function AddMenu({ onFile }: { onFile: (kind: "logo" | "model") => void }) {
  const session = useSession();
  const more = (
    id: string,
    icon: LucideIcon,
    label: string,
    items: readonly (readonly [string, string, () => void])[],
  ) => (
    <SubmenuTrigger>
      <MenuItem id={id} icon={icon}>
        {label}
      </MenuItem>
      <Popover offset={4}>
        <RacMenu className="menu">
          {items.map(([key, name, add]) => (
            <MenuItem key={key} id={key} onAction={add}>
              {name}
            </MenuItem>
          ))}
        </RacMenu>
      </Popover>
    </SubmenuTrigger>
  );
  return (
    <Menu
      trigger={
        <RacButton className="btn scene-tool" aria-label="Add to scene">
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          <span className="scene-tool-name">Add</span>
        </RacButton>
      }
    >
      {SHAPES.map((shape) => (
        <MenuItem
          key={shape}
          id={shape}
          icon={SHAPE_ICONS[shape]}
          onAction={() => insert3d(session, { type: "shape", shape })}
        >
          {SHAPE_NAMES[shape]}
        </MenuItem>
      ))}
      <MenuItem id="text" icon={Type} onAction={() => insert3d(session, { type: "text" })}>
        Text
      </MenuItem>
      <MenuItem
        id="plane"
        icon={RectangleHorizontal}
        onAction={() => insert3d(session, { type: "plane" })}
      >
        Plane
      </MenuItem>
      <MenuItem id="logo" icon={PenTool} onAction={() => onFile("logo")}>
        Logo…
      </MenuItem>
      <MenuItem id="model" icon={Boxes} onAction={() => onFile("model")}>
        Model…
      </MenuItem>
      {more(
        "light",
        Lightbulb,
        "Light",
        LIGHTS.map((light) => [
          light,
          LIGHT_NAMES[light],
          () => insert3d(session, { type: "light", light }),
        ]),
      )}
      <MenuItem id="camera" icon={Camera} onAction={() => insert3d(session, { type: "camera" })}>
        Camera
      </MenuItem>
    </Menu>
  );
}

/** What the handles do and what can be added, over the view; and from where the scene is seen. */
export const SceneTools = memo(function SceneTools({ layer }: { layer: LayerOf<"scene"> }) {
  const session = useSession();
  const tool = useView((s) => s.tool);
  const snap = useView((s) => s.snap);
  const ownAxes = useView((s) => s.ownAxes);
  const picked = useView((s) => s.objects);
  const [file, setFile] = useState<"logo" | "model" | null>(null);
  const scene = sceneOf(layer);
  const object = scene?.objects[picked.at(-1) ?? ""];
  const solid =
    object && object.type !== "group" && object.type !== "light" && object.type !== "camera"
      ? object
      : null;
  const edit = async () => {
    if (!solid || !scene) return;
    const { openMesh } = await import("../mesh/open.ts");
    await openMesh(session, { layer, scene, object: solid }, false);
  };
  return (
    <>
      <div className="scene-tools" role="toolbar" aria-label="3D">
        {TOOLS.map(([id, icon, label, hint]) => (
          <NamedTool
            key={id}
            icon={icon}
            label={label}
            hint={hint}
            on={tool === id}
            onPress={() => session.view.getState().set({ tool: id })}
          />
        ))}
        <span className="scene-gap" />
        <IconButton
          icon={Magnet}
          label="Snap"
          shortcut="Ctrl"
          aria-pressed={snap}
          onPress={() => session.view.getState().set({ snap: !snap })}
        />
        <IconButton
          icon={Axis3d}
          label="Object's own axes"
          aria-pressed={ownAxes}
          onPress={() => session.view.getState().set({ ownAxes: !ownAxes })}
        />
        <span className="scene-gap" />
        <AddMenu onFile={setFile} />
        {solid ? (
          <NamedTool
            icon={Waypoints}
            label="Edit shape"
            isDisabled={Boolean(layer.locked || solid.locked)}
            onPress={() => void edit()}
          />
        ) : null}
      </div>
      {file ? <SceneFileDialog kind={file} into={layer.id} onClose={() => setFile(null)} /> : null}
    </>
  );
});

/** From where the scene is seen, beside the axes; also while its points are edited. */
export const SceneView = memo(function SceneView({ layer }: { layer: LayerOf<"scene"> }) {
  const session = useSession();
  const floor = useView((s) => s.floor);
  const free = useView((s) => orbitIn(session.comp(), s) !== null);
  const camera = sceneOf(layer)?.objects[layer.props.cameraId ?? ""];
  return (
    <div className="scene-view" role="toolbar" aria-label="3D view" aria-orientation="vertical">
      <ViewAxes layer={layer} />
      <div className="scene-view-tools">
        <IconButton
          icon={Frame}
          label="Look at selection"
          shortcut="F"
          onPress={() => lookAt(session)}
        />
        <IconButton
          icon={Orbit}
          label="Free view"
          shortcut="0"
          aria-pressed={free}
          onPress={() => toggleFree(session)}
        />
        {free ? (
          <IconButton
            icon={Grid3x3}
            label="Floor grid"
            aria-pressed={floor}
            onPress={() => session.view.getState().set({ floor: !floor })}
          />
        ) : null}
        {free && camera?.type === "camera" ? (
          <IconButton
            icon={Video}
            label="Set camera to view"
            isDisabled={Boolean(layer.locked || camera.locked)}
            onPress={() => cameraToView(session, layer, camera)}
          />
        ) : null}
      </div>
    </div>
  );
});
