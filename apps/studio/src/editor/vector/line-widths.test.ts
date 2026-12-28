import type { StrokeProfile, VectorAsset, VectorNode } from "@rune/document";
import { strokePath, widthAt } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { dropWidth, putWidth, widthByKey, withProfile } from "./line-widths.ts";
import { splitPath } from "./path-ops.ts";

const lens: StrokeProfile = [
  { at: 0, left: 0, right: 0 },
  { at: 0.5, left: 1, right: 1 },
  { at: 1, left: 0, right: 0 },
];
const node = {
  id: "v_line0001",
  type: "path",
  d: "M0 0L50 0L100 0",
  stroke: "#000000",
  strokeWidth: 10,
  strokeTaper: { start: 0, end: 0 },
} as VectorNode;
const asset: VectorAsset = {
  id: "a_line0001",
  kind: "vector",
  name: "Line",
  viewBox: [0, 0, 100, 10],
  nodes: { v_line0001: node },
  rootIds: ["v_line0001"],
  origin: "drawn",
};

describe("width points", () => {
  it("stay in order and within limits when one is moved past another", () => {
    const made = putWidth(lens, 0, { at: 0.7, left: -1, right: 99 });
    expect(made.index).toBe(1);
    expect(made.profile.map((p) => p.at)).toEqual([0.5, 0.7, 1]);
    expect(made.profile[1]).toMatchObject({ left: 0, right: 20 });
    expect(dropWidth([lens[0]!], 0)).toBeNull();
  });

  it("answer to the keyboard, one side alone when it has the focus", () => {
    const key = (name: string, part: "left" | "middle" = "middle") =>
      widthByKey(lens, 1, part, { key: name, shiftKey: true });
    expect(key("ArrowUp")?.profile?.[1]).toEqual({ at: 0.5, left: 1.25, right: 1.25 });
    expect(key("ArrowDown", "left")?.profile?.[1]).toEqual({ at: 0.5, left: 0.75, right: 1 });
    expect(key("ArrowRight")?.profile?.[1]?.at).toBe(0.6);
    expect(key("Delete")?.profile).toHaveLength(2);
    expect(key("x")).toBeNull();
  });

  it("replace a taper, and each half of a split line keeps its widths", () => {
    const wide = withProfile(asset, node.id, lens);
    expect(wide.nodes[node.id]?.strokeTaper).toBeUndefined();
    const cut = splitPath(wide, node.id, { subpath: 0, anchor: 1 })!;
    const [a, b] = cut.ids.map((id) => cut.asset.nodes[id]?.strokeProfile);
    expect(a?.at(-1)).toMatchObject({ at: 1, left: 1 });
    expect(b?.[0]).toMatchObject({ at: 0, left: 1 });
    const ring: VectorAsset = {
      ...asset,
      nodes: { [node.id]: { ...node, type: "path", d: "M0 0L100 0L100 100L0 100Z" } as VectorNode },
    };
    const opened = splitPath(withProfile(ring, node.id, lens), node.id, { subpath: 0, anchor: 1 })!;
    const turned = opened.asset.nodes[node.id]!.strokeProfile!;
    // The widest place was halfway round; from the second corner that is a quarter of the way.
    expect(widthAt(turned, 0.25).left).toBeCloseTo(1, 2);
    expect(widthAt(turned, 0.75).left).toBeCloseTo(widthAt(lens, 0).left, 2);
    expect(strokePath(cut.asset.nodes[cut.ids[1]!]!)).toContain("M");
  });
});
