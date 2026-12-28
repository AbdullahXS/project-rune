import { isTokenRef, type VectorAsset, type VectorNode } from "@rune/document";
import { colorDistance } from "./color.ts";
import type { Paint } from "./shapes.ts";

export interface PaintUse {
  paint: Paint;
  fills: string[];
  strokes: string[];
  /** Nodes with a gradient stop of this paint. */
  stops: string[];
}

type ColorTokens = Readonly<Record<string, { value: string }>>;

const key = (p: Paint) => (isTokenRef(p) ? `token:${p.token}` : p.toUpperCase());

/** Every distinct paint and the vector node ids that use it. `none` is not a paint. */
export function listPaints(asset: VectorAsset): PaintUse[] {
  const found = new Map<string, PaintUse>();
  const add = (paint: Paint, list: "fills" | "strokes" | "stops", id: string) => {
    if (paint === "none") return;
    let use = found.get(key(paint));
    if (!use) {
      use = { paint, fills: [], strokes: [], stops: [] };
      found.set(key(paint), use);
    }
    if (!use[list].includes(id)) use[list].push(id);
  };
  for (const node of Object.values(asset.nodes)) {
    if (node.fill !== undefined) add(node.fill, "fills", node.id);
    if (node.stroke !== undefined) add(node.stroke, "strokes", node.id);
    for (const stop of node.fillGradient?.stops ?? []) add(stop.color, "stops", node.id);
    for (const part of motifParts(node)) {
      add(part.fill, "fills", node.id);
      for (const stop of part.fillGradient?.stops ?? []) add(stop.color, "stops", node.id);
    }
  }
  return [...found.values()];
}

type Gradient = NonNullable<VectorNode["fillGradient"]>;
const mapStops = (gradient: Gradient, fn: (paint: Paint) => Paint): Gradient => ({
  ...gradient,
  stops: gradient.stops.map((stop) => {
    const color = fn(stop.color);
    return { ...stop, color: color === "none" ? "transparent" : color };
  }),
});

/** What a brush brings along with colours of its own. */
const motifParts = (node: VectorNode) =>
  node.brush && node.brush.kind !== "pen" && !node.brush.tint ? node.brush.motif.parts : [];

function mapPaints(asset: VectorAsset, fn: (paint: Paint) => Paint): VectorAsset {
  const nodes: VectorAsset["nodes"] = {};
  for (const [id, node] of Object.entries(asset.nodes)) {
    const next = { ...node };
    if (next.fill !== undefined) next.fill = fn(next.fill);
    if (next.stroke !== undefined) next.stroke = fn(next.stroke);
    if (next.fillGradient) next.fillGradient = mapStops(next.fillGradient, fn);
    if (next.brush && motifParts(next).length > 0 && next.brush.kind !== "pen") {
      const parts = next.brush.motif.parts.map((part) => ({
        ...part,
        fill: fn(part.fill),
        ...(part.fillGradient && { fillGradient: mapStops(part.fillGradient, fn) }),
      }));
      next.brush = { ...next.brush, motif: { ...next.brush.motif, parts } };
    }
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
