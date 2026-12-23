import { isTokenRef, type VectorAsset } from "@rune/document";
import { colorDistance } from "./color.ts";
import type { Paint } from "./shapes.ts";

export interface PaintUse {
  paint: Paint;
  fills: string[];
  strokes: string[];
}

type ColorTokens = Readonly<Record<string, { value: string }>>;

const key = (p: Paint) => (isTokenRef(p) ? `token:${p.token}` : p.toUpperCase());

/** Every distinct paint and the vector node ids that use it. `none` is not a paint. */
export function listPaints(asset: VectorAsset): PaintUse[] {
  const found = new Map<string, PaintUse>();
  for (const node of Object.values(asset.nodes)) {
    for (const prop of ["fill", "stroke"] as const) {
      const paint = node[prop];
      if (paint === undefined || paint === "none") continue;
      let use = found.get(key(paint));
      if (!use) {
        use = { paint, fills: [], strokes: [] };
        found.set(key(paint), use);
      }
      use[prop === "fill" ? "fills" : "strokes"].push(node.id);
    }
  }
  return [...found.values()];
}

function mapPaints(asset: VectorAsset, fn: (paint: Paint) => Paint): VectorAsset {
  const nodes: VectorAsset["nodes"] = {};
  for (const [id, node] of Object.entries(asset.nodes)) {
    const next = { ...node };
    if (next.fill !== undefined) next.fill = fn(next.fill);
    if (next.stroke !== undefined) next.stroke = fn(next.stroke);
    nodes[id] = next;
  }
  return { ...asset, nodes };
}

/** Returns a new asset with every use of `from` replaced by `to`. */
export const replacePaint = (asset: VectorAsset, from: Paint, to: Paint): VectorAsset =>
  mapPaints(asset, (p) => (key(p) === key(from) ? (isTokenRef(to) ? { ...to } : to) : p));

/** The closest colour token by OKLab distance, or null when there are none within `maxDistance`. */
export function nearestColorToken(
  hex: string,
  colors: ColorTokens,
  maxDistance = Number.POSITIVE_INFINITY,
): { token: string; distance: number } | null {
  let best: { token: string; distance: number } | null = null;
  for (const [name, color] of Object.entries(colors)) {
    const distance = colorDistance(hex, color.value);
    if (distance <= maxDistance && (!best || distance < best.distance)) {
      best = { token: `color.${name}`, distance };
    }
  }
  return best;
}

/** Link literal paints to the nearest colour token (brand recolouring). */
export function mapPaintsToTokens(
  asset: VectorAsset,
  colors: ColorTokens,
  maxDistance?: number,
): VectorAsset {
  return mapPaints(asset, (p) => {
    if (isTokenRef(p) || p === "none" || p === "transparent") return p;
    const hit = nearestColorToken(p, colors, maxDistance);
    return hit ? { token: hit.token } : p;
  });
}
