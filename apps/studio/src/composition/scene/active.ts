import type { Composition, LayerOf } from "@rune/document";
import type { ViewState } from "../view-store.ts";

/**
 * The 3D layer being worked on: the picked one, or with nothing picked the topmost one on screen,
 * so that a click beside everything does not take the 3D tools away. Null while something else is
 * picked.
 */
export function activeScene(
  comp: Composition | undefined,
  { layers, time }: Pick<ViewState, "layers" | "time">,
): LayerOf<"scene"> | null {
  if (!comp) return null;
  const picked = comp.layers[layers.at(-1) ?? ""];
  if (picked) return picked.type === "scene" ? picked : null;
  for (let i = comp.layerOrder.length - 1; i >= 0; i--) {
    const layer = comp.layers[comp.layerOrder[i] as string];
    if (layer?.type === "scene" && !layer.hidden && layer.start <= time && time < layer.end)
      return layer;
  }
  return null;
}
