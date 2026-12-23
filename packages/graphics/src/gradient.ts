import { type Gradient, isTokenRef, type VectorAsset, type VectorNode } from "@rune/document";
import { bounds, combinedPath, type Rect } from "./geometry.ts";
import { formatNumber as f } from "./path.ts";
import { type ElementNode, element } from "./tree.ts";

export type GradientGeometry =
  | { type: "linear"; x1: number; y1: number; x2: number; y2: number }
  | { type: "radial"; cx: number; cy: number; r: number };

/**
 * Where a gradient runs inside a box, with CSS meaning: 0 degrees points up, a linear gradient
 * reaches both far corners and a radial one is a circle out to the farthest corner.
 */
export function gradientGeometry(gradient: Gradient, box: Rect): GradientGeometry {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  if (gradient.type === "radial") {
    return { type: "radial", cx, cy, r: Math.hypot(box.width, box.height) / 2 };
  }
  const a = ((gradient.angle ?? 180) * Math.PI) / 180;
  const half = (Math.abs(box.width * Math.sin(a)) + Math.abs(box.height * Math.cos(a))) / 2;
  const dx = Math.sin(a) * half;
  const dy = -Math.cos(a) * half;
  return { type: "linear", x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy };
}

/** The node's own box, before its transform. Null when there is no area to span (or a group). */
export function localBox(node: VectorNode, asset: VectorAsset): Rect | null {
  if (node.type === "group") return node.combine ? localBox(combinedPath(node), asset) : null;
  const { transform: _, ...untransformed } = node;
  const box = bounds(untransformed as VectorNode, asset);
  return box && box.width > 0 && box.height > 0 ? box : null;
}

/**
 * A `<linearGradient>` or `<radialGradient>` definition. With a box it is placed in user space;
 * without one it stretches over each shape that uses it.
 */
export function gradientElement(
  gradient: Gradient,
  box: Rect | null,
  id: string,
  stopAttrs: (color: Gradient["stops"][number]["color"]) => Record<string, string>,
): ElementNode {
  const at = gradientGeometry(gradient, box ?? { x: 0, y: 0, width: 1, height: 1 });
  const stops = [...gradient.stops]
    .sort((a, b) => a.at - b.at)
    .map((stop) => element("stop", { offset: `${f(stop.at)}%`, ...stopAttrs(stop.color) }));
  const units = box ? "userSpaceOnUse" : "objectBoundingBox";
  return at.type === "linear"
    ? element(
        "linearGradient",
        { id, gradientUnits: units, x1: f(at.x1), y1: f(at.y1), x2: f(at.x2), y2: f(at.y2) },
        stops,
      )
    : element(
        "radialGradient",
        { id, gradientUnits: units, cx: f(at.cx), cy: f(at.cy), r: f(at.r) },
        stops,
      );
}

/** CSS text for swatches and previews, with `colorOf` resolving token references. */
export function gradientCss(
  gradient: Gradient,
  colorOf: (color: Gradient["stops"][number]["color"]) => string,
): string {
  const stops = [...gradient.stops]
    .sort((a, b) => a.at - b.at)
    .map((s) => `${colorOf(s.color)} ${s.at}%`)
    .join(", ");
  return gradient.type === "radial"
    ? `radial-gradient(circle, ${stops})`
    : `linear-gradient(${gradient.angle ?? 180}deg, ${stops})`;
}

/** A starting gradient that fades from a solid fill. */
export function defaultGradient(fill: VectorNode["fill"]): Gradient {
  const from = fill === undefined || fill === "none" ? { token: "color.accent" } : fill;
  const to =
    isTokenRef(from) && from.token === "color.accent" ? { token: "color.text" } : "#ffffff";
  return {
    type: "linear",
    angle: 135,
    stops: [
      { color: from, at: 0 },
      { color: to, at: 100 },
    ],
  };
}
