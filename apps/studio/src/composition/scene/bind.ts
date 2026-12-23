import type { Composition, Layer, LayerOf, RuneDocument, Scene } from "@rune/document";

/**
 * Lets a scene layer be asked for its scene, so that objects, materials and lights are properties
 * of the layer for the timeline, the curve editor, the inspector and the clipboard alike.
 *
 * The link sits under a symbol: it follows `{ ...layer }`, while `structuredClone`, JSON and the
 * document's checks do not see it, so it can never be stored.
 */
const SCENE = Symbol("scene");
type Bound = Layer & { [SCENE]?: Scene };

/** Linked copies, by the stored object they come from: the same as long as nothing changed. */
const comps = new WeakMap<Composition, { scenes: RuneDocument["scenes"]; comp: Composition }>();
const layers = new WeakMap<Layer, { scene: Scene; layer: Layer }>();

function linked(layer: Layer, scene: Scene): Layer {
  const known = layers.get(layer);
  if (known?.scene === scene) return known.layer;
  const next: Bound = { ...layer };
  next[SCENE] = scene;
  layers.set(layer, { scene, layer: next });
  return next;
}

/** The composition with its scene layers linked. */
export function withScenes(doc: RuneDocument, comp: Composition): Composition {
  const { scenes } = doc;
  if (!scenes || !comp) return comp;
  const known = comps.get(comp);
  if (known?.scenes === scenes) return known.comp;
  let all: Composition["layers"] | null = null;
  for (const layer of Object.values(comp.layers)) {
    const scene = layer.type === "scene" ? scenes[layer.props.sceneId] : undefined;
    if (!scene) continue;
    all ??= { ...comp.layers };
    all[layer.id] = linked(layer, scene);
  }
  const bound = all ? { ...comp, layers: all } : comp;
  comps.set(comp, { scenes, comp: bound });
  return bound;
}

export const sceneOf = (layer: Layer | undefined): Scene | undefined =>
  layer?.type === "scene" ? (layer as Bound)[SCENE] : undefined;

type SceneLayer = LayerOf<"scene">;
const tidy = (t: number) => Math.round(t * 1e6) / 1e6;
/** Time of the scene shown at composition time `t`, and back. */
export const toSceneTime = ({ start, props }: SceneLayer, t: number) =>
  tidy(props.offset + (t - start) * props.speed);
export const fromSceneTime = ({ start, props }: SceneLayer, t: number) =>
  tidy(start + (t - props.offset) / props.speed);
