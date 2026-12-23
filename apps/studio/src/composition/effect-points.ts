import {
  type Composition,
  EFFECTS,
  type Layer,
  type RuneDocument,
  type Vec2,
} from "@rune/document";
import { effectParams, propAt, valueAt } from "./properties.ts";

/** Effect parameters that are a place in the frame, such as a light: where they are now. */
export interface EffectPoint {
  path: string;
  name: string;
  /** Composition pixels. */
  at: Vec2;
}

export function effectPoints(
  doc: RuneDocument,
  comp: Composition,
  layer: Layer,
  time: number,
): EffectPoint[] {
  return layer.effects.flatMap((effect) => {
    if (effect.off) return [];
    return effectParams(effect).flatMap(([key, spec]) => {
      if (spec.kind !== "point") return [];
      const path = `effects.${effect.id}.params.${key}`;
      const prop = propAt(layer, path);
      if (!prop) return [];
      const [x, y] = valueAt(doc, prop, time) as Vec2;
      return [
        {
          path,
          name: `${EFFECTS[effect.type].label} ${spec.label}`,
          at: [x * comp.width, y * comp.height] as Vec2,
        },
      ];
    });
  });
}

/** A point dragged to a place in the frame, stored as the fraction of it. */
export const pointValue = (comp: Pick<Composition, "width" | "height">, [x, y]: Vec2): Vec2 => [
  Math.round((x / comp.width) * 10000) / 10000,
  Math.round((y / comp.height) * 10000) / 10000,
];
