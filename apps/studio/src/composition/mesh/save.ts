import type { Scene } from "@rune/document";
import { type OutMaterial, type OutObject, writeGlb, writeObj, writeStl } from "@rune/mesh";
import { reportError } from "../../engine/errors.ts";
import { saveExport } from "../../exports/save.ts";
import type { Session } from "../session.ts";
import { stageLink } from "./stage-link.ts";

export const MESH_FILES = {
  glb: { mime: "model/gltf-binary", write: writeGlb },
  obj: { mime: "model/obj", write: writeObj },
  stl: { mime: "model/stl", write: writeStl },
} as const;
export type MeshFile = keyof typeof MESH_FILES;

/** The picked objects and everything in picked groups, as they are now, in one file. */
export async function saveObjects(
  session: Session,
  layerId: string,
  scene: Scene,
  ids: readonly string[],
  kind: MeshFile,
): Promise<void> {
  const link = stageLink(session);
  const frame = link?.scene(layerId);
  if (!link || !frame) return;
  const view = session.view.getState();
  const inside = (id: string): boolean => {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at && !seen.has(at); at = scene.objects[at]?.parentId) {
      if (ids.includes(at)) return true;
      seen.add(at);
    }
    return false;
  };
  const left: string[] = [];
  const objects = frame.solids
    .filter((s) => inside(s.id))
    .flatMap(({ id, matrices }): OutObject[] => {
      const body = link.renderer.meshOf(frame, id, true);
      const name = scene.objects[id]?.name ?? "Object";
      if (!body) {
        left.push(name);
        return [];
      }
      const materials = body.surfaces.map((s, i): OutMaterial => {
        if (s.type === "own") {
          return { name: s.material.name || `Part ${i + 1}`, ...PLAIN };
        }
        const m = frame.materials[s.material];
        const [r, g, b] = s.color ?? m?.color ?? [0.8, 0.8, 0.8, 1];
        return {
          name: scene.materials[s.material]?.name ?? "Material",
          color: [r, g, b, m?.opacity ?? 1],
          metal: m?.metalness ?? 0,
          rough: m?.roughness ?? 0.5,
        };
      });
      return matrices.map((matrix, i) => ({
        name: matrices.length > 1 ? `${name} ${i + 1}` : name,
        mesh: body.mesh,
        matrix,
        materials,
        edgeAngle: body.edgeAngle,
      }));
    });
  if (!objects.length) return view.set({ notice: "Nothing here has a surface to save." });
  try {
    const { mime, write } = MESH_FILES[kind];
    const open = kind === "stl" && objects.some((o) => !o.mesh.closed);
    const pictures =
      kind !== "stl" &&
      objects.length > 0 &&
      Object.values(frame.materials).some((m) => Object.keys(m.maps).length > 0);
    const name = (scene.objects[ids.at(-1) ?? ""]?.name ?? scene.name).replace(
      /[\\/:*?"<>|]+/g,
      "-",
    );
    await saveExport(new Blob([write(objects)], { type: mime }), `${name}.${kind}`, {
      doc: session.editor.getState().doc,
      parts: [session.comp().id],
    });
    const notes = [
      open && "Some objects have holes and may not print.",
      pictures && "Pictures on materials are not in the file.",
      left.length && `Not loaded yet: ${left.join(", ")}.`,
    ].filter(Boolean);
    view.set({ notice: notes.length ? notes.join(" ") : null });
  } catch (error) {
    const known = error instanceof Error && error.name === "MeshError";
    view.set({ notice: known ? error.message : reportError(error, "save mesh").message });
  }
}
const PLAIN = { color: [0.8, 0.8, 0.8, 1], metal: 0, rough: 0.5 } as const;
