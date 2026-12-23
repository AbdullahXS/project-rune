import { isTokenRef, type Layer, type RuneDocument, resolveToken } from "@rune/document";
import { sceneOf } from "../scene/bind.ts";
import { compileRecipe } from "./compile.ts";
import type { Target } from "./context.ts";
import type { OwnPreset } from "./format.ts";
import type { MatterPreset } from "./matter-types.ts";
import { compileOwn } from "./own.ts";
import { type Placed, placePlan } from "./place.ts";
import type { ScenePreset } from "./scene-types.ts";
import type { PresetKind, Recipe } from "./types.ts";

export type Preset = Recipe | OwnPreset | ScenePreset | MatterPreset;

export const isOwn = (p: Preset): p is OwnPreset => "format" in p;
export const isScene = (p: Preset): p is ScenePreset => "build" in p;
export const isMatter = (p: Preset): p is MatterPreset => "make" in p;
export const presetKey = (p: Preset) => (isOwn(p) ? `own:${p.name}` : p.id);

/** Whether a preset means anything for this kind of layer. */
export function fits(preset: Preset, layer: Layer): boolean {
  if (isScene(preset)) {
    const objects = Object.values(sceneOf(layer)?.objects ?? {});
    return layer.type === "scene" && (!preset.needs || objects.some((o) => o.type === "text"));
  }
  if (layer.type === "null") return false;
  if (isMatter(preset)) {
    return !["audio", "video", "adjustment", "particles", "fluid"].includes(layer.type);
  }
  const kind: PresetKind = preset.kind;
  const needsText =
    kind === "text-in" ||
    kind === "text-out" ||
    (isOwn(preset) ? Boolean(preset.animators?.length) : preset.needs === "text");
  if (needsText) return layer.type === "text";
  if (kind === "shape" || (isOwn(preset) ? Boolean(preset.shape) : preset.needs === "shape")) {
    return layer.type === "shape";
  }
  // An adjustment has no picture of its own to move.
  if (layer.type === "adjustment") return kind === "look";
  return true;
}

/** A colour token the project does not have becomes white, rather than refusing the preset. */
function knownColors(doc: RuneDocument, value: unknown): unknown {
  if (isTokenRef(value)) return resolveToken(doc.dna, value.token) ? value : "#ffffff";
  if (Array.isArray(value)) return value.map((v) => knownColors(doc, v));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, knownColors(doc, v)]));
}

/** The operations that put `preset` on the target layer. One `dispatch` is one undo step. */
export function applyPreset(
  preset: Preset,
  target: Target & { objects?: readonly string[] },
): Placed {
  if (!fits(preset, target.layer)) return { ops: [], skipped: ["It does not suit this layer"] };
  if (target.layer.locked) return { ops: [], skipped: ["The layer is locked"] };
  if (isScene(preset)) {
    const { layer } = target;
    const scene = sceneOf(layer);
    if (layer.type !== "scene" || !scene) return { ops: [], skipped: ["The scene is gone"] };
    const made = preset.build({ ...target, layer, scene });
    return typeof made === "string" ? { ops: [], skipped: [made] } : { ops: made, skipped: [] };
  }
  if (isMatter(preset)) {
    const { comp, layer } = target;
    const { ops, layers } = preset.make(target);
    const index = comp.layerOrder.indexOf(layer.id) + 1;
    return {
      ops: [...ops, { type: "layer.add", params: { compositionId: comp.id, layers, index } }],
      skipped: [],
    };
  }
  const plan = isOwn(preset)
    ? (knownColors(target.doc, compileOwn(preset, target)) as ReturnType<typeof compileOwn>)
    : compileRecipe(preset, target);
  return placePlan(plan, target, preset.name);
}
