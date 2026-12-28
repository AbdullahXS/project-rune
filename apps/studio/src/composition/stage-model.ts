import type { Composition, Layer, RuneDocument, Vec2 } from "@rune/document";
import {
  type Frame,
  type FrameLayer,
  familyOf,
  frameAt,
  isVisibleAt,
  layerMatrix,
  type Matrix,
} from "@rune/motion";
import type { Engine } from "./engine.ts";
import { type Box, contains } from "./geometry.ts";

/** Where the layers are on the stage at one moment. */

export interface Placed {
  layer: Layer;
  matrix: Matrix;
  box: Box;
}

export interface StageModel {
  comp: Composition;
  time: number;
  /** A layer as it stands, or undefined when it is not on screen now. */
  place(id: string): Placed | undefined;
  /** What a layer shows at this moment. */
  frame(id: string): FrameLayer | undefined;
  /** The topmost layer under a comp point that may be picked; `open` ones have nothing there. */
  hit(point: Vec2, open?: (id: string) => boolean): string | null;
}

function collect(frame: Frame): Map<string, FrameLayer> {
  const out = new Map<string, FrameLayer>();
  for (const layer of frame.layers) for (const l of familyOf(layer)) out.set(l.id, l);
  return out;
}

export function stageModel(
  engine: Pick<Engine, "contentBounds">,
  doc: RuneDocument,
  comp: Composition,
  time: number,
  families: ReadonlyMap<string, string> = new Map(),
): StageModel {
  const drawn = collect(frameAt(doc, comp, time));
  const solo = Object.values(comp.layers).some((l) => l.solo);
  const cache = new Map<string, Placed | undefined>();
  const place = (id: string): Placed | undefined => {
    if (cache.has(id)) return cache.get(id);
    const layer = comp.layers[id];
    let placed: Placed | undefined;
    if (layer && isVisibleAt(layer, time) && !layer.hidden) {
      const frame = drawn.get(id);
      if (layer.type === "null") {
        placed = {
          layer,
          matrix: layerMatrix(comp, layer, time),
          box: { x: -50, y: -50, width: 100, height: 100 },
        };
      } else if (layer.type === "adjustment") {
        const { width, height } = comp;
        placed = {
          layer,
          matrix: layerMatrix(comp, layer, time),
          box: { x: -width / 2, y: -height / 2, width, height },
        };
      } else if (frame) {
        const content = frame.content;
        const family = content.type === "text" ? families.get(content.font) : undefined;
        placed = { layer, matrix: frame.matrix, box: engine.contentBounds(content, doc, family) };
      }
    }
    cache.set(id, placed);
    return placed;
  };
  return {
    comp,
    time,
    place,
    frame: (id) => drawn.get(id),
    hit(point, open) {
      for (let i = comp.layerOrder.length - 1; i >= 0; i--) {
        const id = comp.layerOrder[i] as string;
        const layer = comp.layers[id];
        // An adjustment covers everything; it is picked from the timeline.
        if (!layer || layer.locked || layer.type === "adjustment" || (solo && !layer.solo))
          continue;
        const at = place(id);
        if (at && contains(at.box, at.matrix, point) && !open?.(id)) return id;
      }
      return null;
    },
  };
}
