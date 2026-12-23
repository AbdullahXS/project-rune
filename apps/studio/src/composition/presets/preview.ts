import { type Composition, commit, type Layer, type RuneDocument } from "@rune/document";
import { apply, numberAt, transformMatrix, vecAt } from "@rune/motion";
import type { Box } from "../geometry.ts";
import { applyPreset, isMatter, isOwn, isScene, type Preset } from "./apply.ts";
import { durationFor } from "./compile.ts";

/**
 * A preset shown on a copy of the person's own layer: cut out, centred and played round. The
 * copy is made with the same operations as the real thing, so what is shown is what is applied.
 */

export interface Preview {
  doc: RuneDocument;
  compId: string;
  /** Seconds until it starts over. */
  period: number;
  /** A telling moment, for when nothing may move. */
  rest: number;
  /** Shows only that moment. */
  still: boolean;
  width: number;
  height: number;
}

/** Width to height of a preview. */
export const PREVIEW_ASPECT = 1.6;
const HOLD = 0.8;

export function buildPreview(
  doc: RuneDocument,
  comp: Composition,
  layer: Layer,
  box: Box,
  preset: Preset,
  /** Picked objects of a 3D layer. */
  objects: readonly string[] = [],
): Preview | null {
  const at = Math.min(Math.max(0, (layer.start + layer.end) / 2), comp.duration - 1 / comp.fps);
  const seconds =
    isScene(preset) || isMatter(preset) || isOwn(preset) || layer.type !== "text"
      ? preset.duration
      : durationFor(preset, { doc, comp, layer, time: at, box });
  const loops =
    preset.kind === "loop" ||
    preset.kind === "scene-loop" ||
    (!isScene(preset) && !isMatter(preset) && !isOwn(preset) && preset.cycle === true);
  const out = preset.kind === "text-out" || preset.kind === "layer-out";
  // Light and materials are judged on the scene as it stands when everything has arrived.
  const still = preset.kind === "scene-set" || preset.kind === "scene-finish";
  const period = still
    ? Math.max(1 / comp.fps, layer.end - layer.start)
    : preset.kind === "look"
      ? 3
      : loops
        ? Math.max(1, seconds) * 2
        : seconds + HOLD;

  let base: Composition;
  if (layer.type === "adjustment") {
    base = { ...comp, layers: { ...comp.layers }, duration: period };
    for (const id of base.layerOrder) {
      const other = base.layers[id] as Layer;
      base.layers[id] = { ...other, start: 0, end: period };
    }
  } else {
    const scale = vecAt(layer.transform.scale, at);
    const rotation = numberAt(layer.transform.rotation, at);
    const anchor = vecAt(layer.transform.anchor, at);
    const wide = box.width * Math.abs(scale[0]);
    const tall = box.height * Math.abs(scale[1]);
    const room = isScene(preset) ? 1 : isMatter(preset) ? 1.9 : preset.kind === "look" ? 1.25 : 1.6;
    const width = Math.round(
      Math.min(8192, Math.max(64, wide * room, tall * room * PREVIEW_ASPECT)),
    );
    const height = Math.max(16, Math.round(width / PREVIEW_ASPECT));
    // Where the middle of the layer lands when its anchor sits at 0,0.
    const offset = apply(transformMatrix({ anchor, position: [0, 0], scale, rotation }), [
      box.x + box.width / 2,
      box.y + box.height / 2,
    ]);
    const { parentId: _, matte: __, ...own } = layer;
    const alone = {
      ...own,
      hidden: false,
      solo: false,
      locked: false,
      start: 0,
      end: period,
      motionBlur: false,
      transform: {
        anchor: { v: anchor },
        position: { v: [width / 2 - offset[0], height / 2 - offset[1]] },
        scale: { v: scale },
        rotation: { v: rotation },
        opacity: { v: Math.max(0.05, numberAt(layer.transform.opacity, at)) },
      },
    } as Layer;
    base = {
      ...comp,
      width: Math.max(16, width),
      height,
      duration: period,
      motionBlur: { ...comp.motionBlur, enabled: false },
      layers: { [layer.id]: alone },
      layerOrder: [layer.id],
    };
  }
  const staged = { ...doc, compositions: { ...doc.compositions, [comp.id]: base } };
  const target = base.layers[layer.id] as Layer;
  const placed = applyPreset(preset, {
    doc: staged,
    comp: base,
    layer: target,
    time: 0,
    box,
    objects,
    frame: comp,
  });
  if (!placed.ops.length) return null;
  const made = commit(staged, placed.ops, { actor: "user" });
  if (!made.ok) return null;
  const rest = loops ? seconds * 0.3 : out ? period - seconds * 0.5 : seconds * 0.5;
  return {
    doc: made.doc,
    compId: comp.id,
    period,
    rest: still ? period * 0.9 : preset.kind === "look" ? 0 : rest,
    still,
    width: base.width,
    height: base.height,
  };
}
