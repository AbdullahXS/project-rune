import type { Composition, Layer } from "@rune/document";
import { layersTopDown, type Prop, shownProps } from "./properties.ts";
import type { Shown } from "./view-store.ts";

export { propName } from "./properties.ts";

export type Row =
  | { kind: "layer"; id: string; layer: Layer; number: number }
  | { kind: "prop"; id: string; layer: Layer; prop: Prop };

/** One flat list, top layer first, so that only the rows in view need to be drawn. */
export function buildRows(
  comp: Composition,
  open: Record<string, Shown | undefined>,
  objects: readonly string[] = [],
): Row[] {
  const rows: Row[] = [];
  layersTopDown(comp).forEach((layer, i) => {
    rows.push({ kind: "layer", id: layer.id, layer, number: i + 1 });
    const shown = open[layer.id];
    if (!shown) return;
    for (const prop of shownProps(layer, shown, objects)) {
      rows.push({ kind: "prop", id: `${layer.id} ${prop.path}`, layer, prop });
    }
  });
  return rows;
}

/**
 * Where `layer.move` should put a layer dropped above row `target` (in top-down order, `count` for
 * below the last): the index counts from the bottom, without the moved layers.
 */
export function dropIndex(comp: Composition, moving: readonly string[], target: number): number {
  const topDown = [...comp.layerOrder].reverse();
  const below = topDown.slice(target).filter((id) => !moving.includes(id));
  return below.length;
}
