/** Puts a part into a film: as layers from the playhead on, or as things in a 3D scene. */
import {
  type Composition,
  commit,
  createComposition,
  createDocument,
  createId,
  type IdFactory,
  type Layer,
  type LayerOf,
  type Operation,
  type RuneDocument,
  type Scene,
} from "@rune/document";
import { type LayerPart, placeLayers, placeObjects, type ScenePart } from "@rune/patterns/parts";
import { toSceneTime } from "../../composition/scene/bind.ts";
import { newCamera, newSceneLayer } from "../../composition/scene/build.ts";

export type Part = LayerPart | ScenePart;
export const isScenePart = (part: Part): part is ScenePart => "wide" in part;

/** The scene that is meant: the picked one, or else the only one that can be changed. */
export function sceneFor(
  doc: RuneDocument,
  comp: Composition,
  picked: readonly string[],
): LayerOf<"scene"> | null {
  const scenes = comp.layerOrder
    .map((id) => comp.layers[id])
    .filter((l): l is LayerOf<"scene"> => l?.type === "scene" && !l.locked)
    .filter((l) => doc.scenes?.[l.props.sceneId]);
  return (
    scenes.find((l) => picked.includes(l.id)) ?? (scenes.length === 1 ? scenes[0] : null) ?? null
  );
}

export interface Placed {
  ops: Operation[];
  /** What to pick afterwards. */
  layers: string[];
  objects: string[];
}

export function putPart(
  doc: RuneDocument,
  comp: Composition,
  part: Part,
  /** Seconds in the film, and the layers that are picked. */
  at: { time: number; picked?: readonly string[] },
  ids: IdFactory = createId,
): Placed {
  if (!isScenePart(part)) {
    const { ops, layers } = placeLayers(part, doc.dna, comp, at.time, ids);
    const above = Math.max(-1, ...(at.picked ?? []).map((id) => comp.layerOrder.indexOf(id)));
    const index = above < 0 ? comp.layerOrder.length : above + 1;
    return {
      ops: [...ops, { type: "layer.add", params: { compositionId: comp.id, layers, index } }],
      layers: layers.map((l) => l.id),
      objects: [],
    };
  }
  const w = Math.min(comp.width, (comp.height * 16) / 9);
  const own = sceneFor(doc, comp, at.picked ?? []);
  if (own) {
    const scene = doc.scenes?.[own.props.sceneId] as Scene;
    const floor = scene.ground?.y.v ?? -w * 0.15;
    const { ops, objects, materials, root } = placeObjects(
      part,
      doc.dna,
      comp,
      { width: w * 0.3, at: [0, floor, 0], start: Math.max(0, toSceneTime(own, at.time)) },
      ids,
    );
    const add = { sceneId: scene.id, objects, ...(materials.length && { materials }) };
    return {
      ops: [...ops, { type: "object.add", params: add }],
      layers: [own.id],
      objects: [root],
    };
  }
  // No scene yet: one with light, a floor and a camera that shows the whole part.
  const width = Math.min(comp.width * 0.62, (comp.height * 0.62 * part.wide) / part.tall);
  const floor = Math.round((-width * part.tall) / part.wide / 2);
  const made = newSceneLayer(doc, comp, { type: "group" }, { ids });
  const { ops, objects, materials } = placeObjects(
    part,
    doc.dna,
    comp,
    { width, at: [0, floor, 0], start: 0 },
    ids,
  );
  const out = made.ops.map((op) => {
    if (op.type === "layer.add") {
      const { layers } = op.params as { layers: Layer[] };
      const named = layers.map((l) => ({ ...l, name: part.name }));
      return { ...op, params: { ...(op.params as object), layers: named } };
    }
    if (op.type !== "scene.add") return op;
    const { scene } = op.params as { scene: Scene };
    const { [made.objectId]: _, ...rest } = scene.objects;
    const old = Object.values(rest).find((o) => o.type === "camera");
    const camera = { ...newCamera(comp, 9, ids), id: old?.id ?? ids("o") };
    const all = [...objects, ...Object.values(rest).map((o) => (o === old ? camera : o))];
    return {
      type: "scene.add",
      params: {
        scene: {
          ...scene,
          name: part.name,
          ground: {
            y: { v: floor },
            shadow: { v: 0.5 },
            softness: { v: 0.6 },
            reflection: { v: 0.06 },
          },
          objects: Object.fromEntries(all.map((o) => [o.id, o])),
          objectOrder: all.map((o) => o.id),
          materials: Object.fromEntries(materials.map((m) => [m.id, m])),
        },
      },
    };
  }) as Operation[];
  return { ops: [...ops, ...out], layers: [made.layerId], objects: [] };
}

/** A small film that shows nothing but the part, in the look of the project. */
export function partPreview(dna: RuneDocument["dna"], part: Part): RuneDocument {
  const base = createDocument({ name: part.name, dna });
  const comp = createComposition({
    width: 960,
    height: 540,
    fps: 25,
    duration: part.seconds ?? 4,
    // Titles for footage are light, so they are shown on something dark.
    background: isScenePart(part) ? "#d9d7d2" : "#2b3036",
  });
  const add: Operation = { type: "composition.add", params: { composition: comp } };
  const { ops } = putPart(base, comp, part, { time: 0 });
  const made = commit(base, [add, ...ops], { actor: "user", ids: createId });
  if (!made.ok) throw new Error(`${part.id}: ${made.error.message}`);
  return made.doc;
}
