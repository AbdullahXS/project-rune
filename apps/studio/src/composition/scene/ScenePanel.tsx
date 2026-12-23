import type { Composition, LayerOf, RuneDocument } from "@rune/document";
import { useView } from "../context.tsx";
import { sceneOf } from "./bind.ts";
import { EnvironmentSection } from "./EnvironmentSection.tsx";
import { MaterialList, MaterialSection } from "./MaterialSection.tsx";
import { ObjectList } from "./ObjectList.tsx";
import { ObjectSection } from "./ObjectSection.tsx";
import "./scene.css";

/** The inspector of a 3D layer: its objects, the picked one or a material, and the environment. */
export function ScenePanel({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"scene">;
}) {
  const scene = sceneOf(layer);
  const picked = useView((s) => s.objects);
  const chosen = useView((s) => s.material);
  if (!scene) return null;
  // What was picked may be gone by undo.
  const own = (id: string | null | undefined, record: object) =>
    id && Object.hasOwn(record, id) ? id : null;
  const object = scene.objects[own(picked.at(-1), scene.objects) ?? ""];
  const material = scene.materials[own(chosen, scene.materials) ?? ""];
  const at = { comp, layer, scene };
  return (
    <>
      <ObjectList key={scene.id} {...at} />
      {material ? (
        <MaterialSection key={material.id} {...at} doc={doc} material={material} />
      ) : object ? (
        <ObjectSection key={object.id} {...at} doc={doc} object={object} />
      ) : null}
      <MaterialList {...at} />
      <EnvironmentSection {...at} doc={doc} />
    </>
  );
}
