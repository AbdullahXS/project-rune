import type { SceneObject, SceneObjectOf } from "@rune/document";
import { lazy, Suspense } from "react";
import { Button as RacButton } from "react-aria-components";
import { reportError } from "../../engine/errors.ts";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { Section } from "../inspector/parts.tsx";
import type { SceneContext } from "../scene/fields.tsx";
import type { MeshFile } from "./save.ts";
import { stageLink } from "./stage-link.ts";
import "./mesh.css";

/** The way from any body to one whose points can be moved. The tools load when they are needed. */

const load = () => import("./index.ts");
const Panel = lazy(async () => {
  const { MeshPanel, targetOf } = await load();
  return {
    default: function Editing(props: SceneContext) {
      const session = useSession();
      const target = targetOf(session);
      return target ? <MeshPanel {...props} target={target} /> : null;
    },
  };
});

const FILES: readonly [MeshFile, string][] = [
  ["glb", "glTF (.glb)"],
  ["obj", "OBJ"],
  ["stl", "STL for printing"],
];

type Solid = Exclude<SceneObject, SceneObjectOf<"group" | "light" | "camera">>;

export function MeshSection(props: SceneContext & { object: Solid }) {
  const { layer, scene, object } = props;
  const session = useSession();
  const editing = useView((s) => s.meshEdit === object.id);
  const disabled = Boolean(layer.locked || object.locked);

  const open = async (apply: boolean) => {
    try {
      const { toMesh, loadMesh, editMesh } = await load();
      let made = object as SceneObject;
      if (object.type !== "mesh" || apply) {
        const link = stageLink(session);
        const frame = link?.scene(layer.id);
        if (!link || !frame) return;
        if (toMesh(session, link.renderer, frame, { layer, scene, object }, apply)) return;
        made = session.editor.getState().doc.scenes?.[scene.id]?.objects[object.id] ?? made;
      }
      if (made.type !== "mesh") return;
      const mesh = await loadMesh(session.editor.getState().doc.assets[made.assetId]);
      if (!mesh) {
        session.view.getState().set({ notice: `"${object.name}" is not on this device.` });
        return;
      }
      if (!apply) editMesh(session, object.id);
    } catch (error) {
      session.view.getState().set({ notice: reportError(error, "open mesh").message });
    }
  };
  const save = async (kind: MeshFile) => {
    const { saveObjects } = await load();
    await saveObjects(session, layer.id, scene, session.view.getState().objects, kind);
  };
  const steps = object.modifiers?.some((m) => !m.off);
  return (
    <>
      <Section label="Mesh" title="Mesh">
        <div className="mesh-actions">
          {editing ? (
            <Button onPress={() => session.view.getState().set({ meshEdit: null })}>Done</Button>
          ) : (
            <Button isDisabled={disabled} onPress={() => void open(false)}>
              {object.type === "mesh" ? "Edit mesh" : "Convert to mesh"}
            </Button>
          )}
          {editing ? null : (
            <Menu trigger={<RacButton className="btn">Save as</RacButton>}>
              {FILES.map(([id, label]) => (
                <MenuItem key={id} id={id} onAction={() => void save(id)}>
                  {label}
                </MenuItem>
              ))}
            </Menu>
          )}
          {steps && !editing ? (
            <Button isDisabled={disabled} onPress={() => void open(true)}>
              Apply modifiers
            </Button>
          ) : null}
        </div>
      </Section>
      {editing ? (
        <Suspense fallback={null}>
          <Panel comp={props.comp} layer={layer} scene={scene} />
        </Suspense>
      ) : null}
    </>
  );
}
