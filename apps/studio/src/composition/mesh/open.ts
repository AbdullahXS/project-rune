import type { SceneObject } from "@rune/document";
import { reportError } from "../../engine/errors.ts";
import type { SceneContext } from "../scene/fields.tsx";
import type { Session } from "../session.ts";
import { toMesh } from "./convert.ts";
import { loadMesh } from "./files.ts";
import { stageLink } from "./stage-link.ts";
import { editMesh } from "./state.ts";

type Solid = Parameters<typeof toMesh>[3]["object"];

/** Any body becomes one whose points can be moved, and its points are shown unless `apply`. */
export async function openMesh(
  session: Session,
  { layer, scene, object }: Omit<SceneContext, "comp"> & { object: Solid },
  apply: boolean,
): Promise<void> {
  try {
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
}
