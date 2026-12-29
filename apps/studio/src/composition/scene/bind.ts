import type { Composition, Layer, LayerOf, RuneDocument, Scene } from "@rune/document";
import { sourceTime } from "@rune/motion";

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
export const toSceneTime = (layer: SceneLayer, t: number) => tidy(sourceTime(layer, t));
/** Along a curve the first moment of the layer that shows it, or the one that comes nearest. */
export function fromSceneTime(layer: SceneLayer, t: number): number {
  const { start, end, props } = layer;
  if (!props.time) return tidy(start + (t - props.offset) / props.speed);
  const steps = 600;
  const at = (i: number) => start + ((end - start) * i) / steps;
  let best = start;
  for (let i = 0; i <= steps; i++) {
    const [a, b] = [sourceTime(layer, at(i)) - t, sourceTime(layer, at(i + 1)) - t];
    if (Math.abs(a) < Math.abs(sourceTime(layer, best) - t)) best = at(i);
    if (i === steps || a * b > 0) continue;
    let [lo, hi] = [at(i), at(i + 1)];
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if ((sourceTime(layer, mid) - t) * a > 0) lo = mid;
      else hi = mid;
    }
    return tidy(a === 0 ? at(i) : hi);
  }
  return tidy(best);
}
