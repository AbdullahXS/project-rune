/** What the parts of a drawing are called. */
import type { VectorNode } from "@rune/document";
import { liveOf } from "@rune/graphics";

export const KIND_NAMES = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  polygon: "Polygon",
  star: "Star",
  arrow: "Arrow",
  bubble: "Speech bubble",
};
const COMBINED = {
  union: "Union",
  subtract: "Subtract",
  intersect: "Intersect",
  exclude: "Exclude",
};

export function nodeLabel(node: VectorNode): string {
  if (node.name) return node.name;
  if (node.type === "group") {
    return node.combine
      ? COMBINED[node.combine.kind]
      : node.repeat
        ? "Repeat"
        : node.blend
          ? "Blend"
          : "Group";
  }
  if (node.type === "line") return node.strokeEnd || node.strokeStart ? "Arrow" : "Line";
  const live = liveOf(node);
  return live ? KIND_NAMES[live.kind] : "Path";
}
