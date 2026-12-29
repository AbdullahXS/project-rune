import {
  type Composition,
  copyLayers,
  createLayer,
  type Layer,
  type LayerOf,
  type LayerProps,
  type LayerType,
  type Operation,
  type RuneDocument,
  releaseSources,
  type Scene,
  type SceneObject,
  sourceLayers,
  type VideoAsset,
} from "@rune/document";
import { type EasingName, snapToFrame } from "@rune/motion";
import {
  copyKeys,
  deleteKeys,
  duplicateLayers,
  easeSelected,
  eventTimes,
  holdSelected,
  type KeyClip,
  moveLayers,
  nextName,
  nudgeLayers,
  pasteKeys,
  removeLayers,
  setOp,
  splitLayers,
  trimLayers,
  writeValue,
} from "./edits.ts";
import { putCues, removeCue } from "./film/captions.ts";
import { removePoint } from "./geometry.ts";
import { animOf, layersTopDown, propAt, TRANSFORM_PATHS, valueAt } from "./properties.ts";
import { activeScene } from "./scene/active.ts";
import { besideStep, shiftObject } from "./scene/beside.ts";
import { sceneOf } from "./scene/bind.ts";
import { duplicateObjects, removeObjects, selectionRoots } from "./scene/build.ts";
import { showNew } from "./scene/look.ts";
import { scenePath } from "./scene/props.ts";
import type { Session } from "./session.ts";
import type { Shown } from "./view-store.ts";

/** What keys, menus and buttons do. */

const chosen = (s: Session): Layer[] => {
  const comp = s.comp();
  return s.view.getState().layers.flatMap((id) => comp.layers[id] ?? []);
};

export const lastTime = (comp: Composition) =>
  Math.max(0, snapToFrame(comp.duration - 1 / comp.fps, comp.fps));

export function seek(s: Session, t: number) {
  const comp = s.comp();
  s.view.getState().setTime(Math.min(lastTime(comp), Math.max(0, snapToFrame(t, comp.fps))));
}

export const stepFrames = (s: Session, frames: number) =>
  seek(s, s.view.getState().time + frames / s.comp().fps);

export function togglePlay(s: Session) {
  const view = s.view.getState();
  view.play(!view.playing);
}

/** Previous or next keyframe, layer start or end among the picked layers (all if none). */
export function jump(s: Session, by: 1 | -1, keysOnly = false) {
  const comp = s.comp();
  const t = s.view.getState().time;
  const layers = chosen(s);
  const times = eventTimes(layers.length ? layers : layersTopDown(comp), keysOnly);
  const next =
    by > 0 ? times.find((x) => x > t + 1e-4) : [...times].reverse().find((x) => x < t - 1e-4);
  if (next !== undefined) seek(s, next);
}

/** I and O: the playhead to where the picked layer starts or ends. */
export function goEdge(s: Session, edge: "start" | "end") {
  const layer = chosen(s).at(-1);
  if (layer) seek(s, edge === "start" ? layer.start : layer.end - 1 / s.comp().fps);
}

/** [ and ]: the picked layers move so that they start or end at the playhead. */
export function alignToPlayhead(s: Session, edge: "start" | "end") {
  const comp = s.comp();
  const t = s.view.getState().time;
  const layers = chosen(s);
  const ops = layers.flatMap((l) =>
    moveLayers(comp, [l.id], edge === "start" ? t - l.start : t + 1 / comp.fps - l.end),
  );
  s.run(ops, "Move layers");
}

export function trimToPlayhead(s: Session, edge: "start" | "end") {
  const comp = s.comp();
  const t = s.view.getState().time + (edge === "end" ? 1 / comp.fps : 0);
  s.run(trimLayers(comp, s.view.getState().layers, edge, t), "Trim layers");
}

/** Ctrl Shift D: cuts the picked layers, or all under the playhead, in two. */
export function split(s: Session) {
  const comp = s.comp();
  const view = s.view.getState();
  const ids = view.layers.length ? view.layers : comp.layerOrder;
  const { ops, ids: made } = splitLayers(comp, ids, view.time);
  if (ops.length && !s.run(ops, "Split layers")) view.selectLayers(made);
}

export function ease(s: Session, name: EasingName) {
  s.run(easeSelected(s.comp(), s.view.getState().keys, name), "Easing");
}

export function hold(s: Session, on: boolean) {
  s.run(holdSelected(s.comp(), s.view.getState().keys, on), on ? "Hold keys" : "Release keys");
}

export type Reveal = "position" | "scale" | "rotation" | "opacity" | "anchor" | "animated";

/** P, S, R, T, A show one property; U everything animated. Pressing again closes. */
/** The objects picked inside the primary layer's scene: most actions are about them then. */
function pickedObjects(s: Session) {
  const { layers, objects } = s.view.getState();
  const layer = s.comp().layers[layers.at(-1) ?? ""];
  const scene = sceneOf(layer);
  if (layer?.type !== "scene" || !scene || layer.locked) return null;
  const here = objects.filter((id) => scene.objects[id]);
  return here.length ? { layer, scene, objects: here } : null;
}

export function reveal(s: Session, what: Reveal) {
  const view = s.view.getState();
  const picked = pickedObjects(s);
  if (picked && (what === "position" || what === "scale" || what === "rotation")) {
    const shown = picked.objects.map((id) => scenePath("object", id, what));
    const { id } = picked.layer;
    const same = JSON.stringify(view.open[id]) === JSON.stringify(shown);
    view.show(id, same ? undefined : shown);
    return;
  }
  const ids = view.layers.length ? view.layers : s.comp().layerOrder;
  const shown: Shown = what === "animated" ? "animated" : [TRANSFORM_PATHS[what]];
  const same = ids.every((id) => JSON.stringify(view.open[id]) === JSON.stringify(shown));
  const open = { ...view.open };
  for (const id of ids) open[id] = same ? undefined : shown;
  view.set({ open });
}

export function selectAll(s: Session) {
  const view = s.view.getState();
  const layer = activeScene(s.comp(), view);
  const scene = sceneOf(layer ?? undefined);
  if (!layer || !scene) return view.selectLayers(s.comp().layerOrder);
  if (view.layers.at(-1) !== layer.id) view.selectLayers([layer.id]);
  // What is picked to be worked on: neither locked nor out of sight, and no cameras.
  const all = Object.values(scene.objects).filter(
    (o) => !o.hidden && !o.locked && o.type !== "camera" && o.type !== "light",
  );
  view.set({ objects: all.map((o) => o.id), material: null, keys: [] });
}

export function deselect(s: Session) {
  const view = s.view.getState();
  if (view.pathEdit) view.set({ pathEdit: null, point: null });
  else if (view.keys.length) view.set({ keys: [] });
  else if (view.cue !== null) view.set({ cue: null });
  else if (view.objects.length) view.set({ objects: [], material: null });
  else view.selectLayers([]);
}

export function remove(s: Session) {
  const comp = s.comp();
  const view = s.view.getState();
  const { pathEdit, point, keys, layers, time } = view;
  if (pathEdit && point !== null) {
    const layer = comp.layers[pathEdit.layerId];
    const prop = layer && propAt(layer, pathEdit.path);
    if (!prop) return;
    const anim = animOf(prop) as { v: never; keys?: { v: never; t: number }[] };
    // Every key loses the point, so the outline keeps morphing point by point.
    const next = anim.keys
      ? { ...anim, keys: anim.keys.map((k) => ({ ...k, v: removePoint(k.v, point) })) }
      : { v: removePoint(valueAt(s.editor.getState().doc, prop, time) as never, point) };
    s.run([setOp(comp, pathEdit.layerId, pathEdit.path, next)], "Delete point");
    view.set({ point: null });
    return;
  }
  if (keys.length) {
    s.run(deleteKeys(comp, keys), "Delete keys");
    view.set({ keys: [] });
    return;
  }
  const words = comp.layers[layers.at(-1) ?? ""];
  if (words?.type === "captions" && view.cue !== null && words.props.cues[view.cue]) {
    if (!words.locked) s.run(putCues(comp, words, removeCue(words, view.cue)), "Delete subtitle");
    view.set({ cue: null });
    return;
  }
  const picked = pickedObjects(s);
  if (picked) {
    s.run(removeObjects(picked.layer, picked.scene, picked.objects), "Delete objects");
    const left = sceneOf(s.comp().layers[picked.layer.id])?.objects ?? {};
    view.set({ objects: picked.objects.filter((id) => left[id]) });
    return;
  }
  s.run(removeLayers(comp, layers), layers.length > 1 ? "Delete layers" : "Delete layer");
  view.selectLayers(s.view.getState().layers.filter((id) => s.comp().layers[id]));
}

/** Copies beside their originals, where they can be seen and taken. */
function addCopies(
  s: Session,
  layer: LayerOf<"scene">,
  scene: Scene,
  objects: readonly string[],
  label: string,
) {
  const { ops, ids } = duplicateObjects(layer, scene, objects);
  const roots = new Set(ids);
  const by = besideStep(s, layer.id, scene, objects);
  for (const op of ops) {
    if (op.type !== "object.add") continue;
    const { objects: made } = op.params as { objects: SceneObject[] };
    for (const o of made) if (roots.has(o.id)) shiftObject(o, by);
  }
  if (!ops.length || s.run(ops, label)) return;
  s.view.getState().set({ objects: ids, material: null });
  showNew(s, ids);
}

export function duplicate(s: Session) {
  const picked = pickedObjects(s);
  if (picked) {
    addCopies(s, picked.layer, picked.scene, picked.objects, "Duplicate objects");
    return;
  }
  const { ops, ids } = duplicateLayers(s.comp(), s.view.getState().layers);
  if (ops.length && !s.run(ops, "Duplicate layers")) s.view.getState().selectLayers(ids);
}

/** The camera paths that copied clips go by, for each file. The project may have dropped them since. */
type CameraPaths = Map<string, NonNullable<VideoAsset["cameraPaths"]>>;

function cameraPathsOf(doc: RuneDocument, layers: readonly Layer[]): CameraPaths {
  const out: CameraPaths = new Map();
  for (const { type, props } of layers) {
    const asset = type === "video" ? doc.assets[props.assetId] : undefined;
    if (type !== "video" || asset?.kind !== "video" || !props.stabilise) continue;
    const { path } = props.stabilise;
    const { sha256 } = asset.storage;
    const camera = asset.cameraPaths?.[path];
    if (camera) out.set(sha256, { ...out.get(sha256), [path]: camera });
  }
  return out;
}

/** Brings back what the footage of this project lacks of them. */
function bringCameraPaths(doc: RuneDocument, layers: readonly Layer[], cameras: CameraPaths) {
  const files = new Set(layers.flatMap((l) => (l.type === "video" ? [l.props.assetId] : [])));
  return [...files].flatMap((id): Operation[] => {
    const asset = doc.assets[id];
    const known = asset?.kind === "video" && cameras.get(asset.storage.sha256);
    if (!known || Object.keys(known).every((path) => asset.cameraPaths?.[path])) return [];
    const cameraPaths = { ...known, ...asset.cameraPaths };
    return [{ type: "asset.replace", params: { asset: { ...asset, cameraPaths } } }];
  });
}

let clipboard:
  | { keys: KeyClip }
  | { layers: Layer[]; from: string; cameras: CameraPaths }
  | { objects: string[]; scene: Scene }
  | null = null;

export function copy(s: Session): boolean {
  const comp = s.comp();
  const { keys, layers } = s.view.getState();
  const clip = copyKeys(comp, keys);
  const picked = pickedObjects(s);
  if (clip) clipboard = { keys: clip };
  else if (picked) clipboard = { objects: picked.objects, scene: structuredClone(picked.scene) };
  else if (layers.length) {
    const copied = comp.layerOrder
      .filter((id) => layers.includes(id))
      .map((id) => structuredClone(comp.layers[id] as Layer));
    const cameras = cameraPathsOf(s.editor.getState().doc, copied);
    clipboard = { from: comp.id, layers: copied, cameras };
  } else return false;
  return true;
}

export function paste(s: Session) {
  if (!clipboard) return;
  const comp = s.comp();
  const view = s.view.getState();
  if ("keys" in clipboard) {
    const { ops, keys } = pasteKeys(comp, clipboard.keys, view.time, view.layers);
    if (ops.length && !s.run(ops, "Paste keys")) view.selectKeys(keys);
    return;
  }
  if ("objects" in clipboard) {
    // Into the scene they came from. Their materials and links are only there.
    const layer = activeScene(comp, view);
    const scene = sceneOf(layer ?? undefined);
    if (!layer || !scene) return;
    if (scene.id !== clipboard.scene.id) {
      view.set({ notice: "3D objects can only be pasted into their own scene." });
      return;
    }
    const { objects } = clipboard;
    const source = objects.every((id) => scene.objects[id]) ? scene : clipboard.scene;
    if (view.layers.at(-1) !== layer.id) view.selectLayers([layer.id]);
    addCopies(s, layer, source, objects, "Paste objects");
    return;
  }
  const layers = copyLayers(clipboard.layers);
  for (const layer of layers) {
    layer.name = nextName(comp, layer.name);
    // A parent or matte left behind in another composition cannot come along.
    const here = (id: string) => comp.layers[id] || layers.some((l) => l.id === id);
    if (layer.parentId && !here(layer.parentId)) delete layer.parentId;
    if (layer.matte && !here(layer.matte.layerId)) delete layer.matte;
    if (layer.transitionIn?.from && !here(layer.transitionIn.from)) delete layer.transitionIn;
    releaseSources(
      layer,
      new Set(sourceLayers(layer).flatMap((s) => (here(s.layerId) ? [] : [s.layerId]))),
    );
  }
  const error = s.run(
    [
      ...bringCameraPaths(s.editor.getState().doc, layers, clipboard.cameras),
      { type: "layer.add", params: { compositionId: comp.id, layers } },
    ],
    "Paste layers",
  );
  if (!error) view.selectLayers(layers.map((l) => l.id));
}

/** Arrow keys: the picked layers one composition pixel over. */
export function nudge(s: Session, dx: number, dy: number): boolean {
  const comp = s.comp();
  const { time } = s.view.getState();
  const doc = s.editor.getState().doc;
  const picked = pickedObjects(s);
  if (picked) {
    const moved = selectionRoots(picked.scene, picked.objects).flatMap((o) => {
      const path = scenePath("object", o.id, "position");
      const prop = propAt(picked.layer, path);
      if (!prop) return [];
      const [x, y, z] = valueAt(doc, prop, time) as [number, number, number];
      return writeValue(comp, { layerId: picked.layer.id, path }, time, [x + dx, y - dy, z]);
    });
    if (!moved.length) return false;
    s.run(moved, "Nudge", "comp-nudge");
    return true;
  }
  const ops = chosen(s).flatMap((layer) => {
    const prop = propAt(layer, TRANSFORM_PATHS.position);
    if (!prop || prop.locked || layer.locked) return [];
    const [x, y] = valueAt(doc, prop, time) as [number, number];
    return writeValue(comp, { layerId: layer.id, path: prop.path }, time, [x + dx, y + dy]);
  });
  if (!ops.length) return false;
  s.run(ops, "Nudge", "comp-nudge");
  return true;
}

export function reorder(s: Session, by: 1 | -1) {
  s.run(nudgeLayers(s.comp(), s.view.getState().layers, by), "Reorder layers");
}

export function setWorkEdge(s: Session, edge: 0 | 1) {
  const comp = s.comp();
  const view = s.view.getState();
  const [from, to] = view.work ?? [0, comp.duration];
  const t = view.time + (edge === 1 ? 1 / comp.fps : 0);
  const next: [number, number] =
    edge === 0 ? [t, to > t ? to : comp.duration] : [from < t ? from : 0, t];
  view.set({ work: next });
}

export type NewLayer = {
  type: LayerType;
  name?: string;
  props?: Partial<LayerProps<LayerType>>;
} & Partial<Pick<Layer, "effects" | "blend" | "motionBlur">>;

/** Adds a layer above the picked one (on top otherwise), in the middle, from the playhead on. */
export function addLayer(s: Session, spec: NewLayer): string | null {
  const comp = s.comp();
  const view = s.view.getState();
  const layer = createLayer(comp, spec.type, {
    ...(spec.props && { props: spec.props as never }),
    ...(spec.effects && { effects: spec.effects }),
    ...(spec.blend && { blend: spec.blend }),
    ...(spec.motionBlur !== undefined && { motionBlur: spec.motionBlur }),
  }) as Layer;
  layer.name = nextName(comp, (spec.name ?? layer.name).slice(0, 120));
  const above = view.layers.at(-1);
  const index = above ? comp.layerOrder.indexOf(above) + 1 : comp.layerOrder.length;
  const error = s.run(
    [{ type: "layer.add", params: { compositionId: comp.id, layers: [layer], index } }],
    `Add ${layer.name}`,
  );
  if (!error) view.selectLayers([layer.id]);
  return error;
}
