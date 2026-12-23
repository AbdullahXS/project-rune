/** Placing a library shape or icon inside existing artwork. */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import { addNode } from "./model.ts";

/** Adds `source` as one group, centred and sized to half of the artwork's frame. */
export function fitInto(
  target: VectorAsset,
  source: VectorAsset,
  parent: string | null = null,
): { asset: VectorAsset; id: string } {
  const [x, y, width, height] = target.viewBox;
  const [sx, sy, sw, sh] = source.viewBox;
  const k = Math.min(width / (sw || 1), height / (sh || 1)) / 2;
  const fresh = new Map(Object.keys(source.nodes).map((id) => [id, createId("v")]));
  const nodes: VectorAsset["nodes"] = {};
  for (const [old, node] of Object.entries(source.nodes)) {
    const id = fresh.get(old)!;
    nodes[id] =
      node.type === "group"
        ? { ...node, id, children: node.children.map((c) => fresh.get(c)!) }
        : { ...node, id };
  }
  const group: VectorNode = {
    id: createId("v"),
    type: "group",
    name: source.name,
    children: source.rootIds.map((id) => fresh.get(id)!),
    transform: {
      x: x + width / 2 - (sx + sw / 2) * k,
      y: y + height / 2 - (sy + sh / 2) * k,
      rotate: 0,
      scaleX: k,
      scaleY: k,
    },
  };
  const merged = { ...target, nodes: { ...target.nodes, ...nodes } };
  return { asset: addNode(merged, group, parent), id: group.id };
}
