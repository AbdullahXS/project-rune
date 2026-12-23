import type { LayerOf, Vec3 } from "@rune/document";
import { Move3d, Orbit, Rotate3d, Scaling, Video } from "lucide-react";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { writeValue } from "../edits.ts";
import type { SceneOrbit } from "../view-store.ts";
import { sceneOf, toSceneTime } from "./bind.ts";
import { eyeOf, rotationOf } from "./orbit.ts";
import { scenePath } from "./props.ts";
import { intoSpace, originOf, parentOf } from "./view.ts";

const TOOLS = [
  ["move", Move3d, "Move", "W"],
  ["rotate", Rotate3d, "Rotate", "E"],
  ["scale", Scaling, "Scale", "Y"],
] as const;

/** What the handles do, and whether the scene is seen through its camera or freely. */
export function SceneTools({
  layer,
  start,
}: {
  layer: LayerOf<"scene">;
  start(): SceneOrbit | null;
}) {
  const session = useSession();
  const tool = useView((s) => s.tool);
  const orbit = useView((s) => s.orbit);
  const { cameraId } = layer.props;
  const camera = sceneOf(layer)?.objects[cameraId ?? ""];

  /** Puts the scene's camera where the free view stands. */
  const place = () => {
    const comp = session.comp();
    const { time } = session.view.getState();
    const scene = sceneOf(layer);
    if (!orbit || !scene || camera?.type !== "camera") return;
    const parent = parentOf(scene, camera, toSceneTime(layer, time));
    const eye = eyeOf(orbit);
    const from = originOf(parent);
    const position = intoSpace(parent, eye.map((v, i) => v - (from[i] as number)) as Vec3);
    const value = (path: string, v: Vec3) =>
      writeValue(comp, { layerId: layer.id, path: scenePath("object", camera.id, path) }, time, v);
    if (!position) return;
    const rounded = position.map((v) => Math.round(v * 100) / 100) as Vec3;
    session.run(
      [
        ...value("position", rounded),
        // A camera that follows an object turns by itself.
        ...(camera.targetId ? [] : value("rotation", rotationOf(orbit))),
      ],
      "Set camera to view",
    );
    session.view.getState().set({ orbit: null });
  };

  return (
    <div className="scene-tools" role="toolbar" aria-label="3D">
      {TOOLS.map(([id, icon, label, shortcut]) => (
        <IconButton
          key={id}
          icon={icon}
          label={label}
          shortcut={shortcut}
          aria-pressed={tool === id}
          onPress={() => session.view.getState().set({ tool: id })}
        />
      ))}
      <IconButton
        icon={Orbit}
        label="Free view"
        shortcut="Alt+drag"
        aria-pressed={Boolean(orbit)}
        onPress={() => session.view.getState().set({ orbit: orbit ? null : start() })}
      />
      {orbit && camera ? (
        <IconButton
          icon={Video}
          label="Set camera to view"
          isDisabled={Boolean(layer.locked || camera.locked)}
          onPress={place}
        />
      ) : null}
    </div>
  );
}
