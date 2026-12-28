import type { VectorAsset, VectorNode } from "@rune/document";
import { assetBounds, bounds, shownChildren } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import {
  blendParts,
  expandBlend,
  followLine,
  goodSteps,
  makeBlend,
  reverseBlend,
  withSteps,
} from "./blends.ts";
import { newBrush } from "./brushes.ts";
import { expandLine } from "./expand.ts";
import { transformNodes, ungroupNodes } from "./model.ts";

type Group = Extract<VectorNode, { type: "group" }>;
const asset = (): VectorAsset => ({
  id: "a_test0001",
  kind: "vector",
  name: "Test",
  viewBox: [0, 0, 200, 100],
  origin: "drawn",
  rootIds: ["v_a0000000", "v_b0000000", "v_way00000"],
  nodes: {
    v_a0000000: {
      id: "v_a0000000",
      type: "rect",
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      fill: { token: "color.accent" },
    },
    v_b0000000: {
      id: "v_b0000000",
      type: "ellipse",
      cx: 150,
      cy: 10,
      rx: 10,
      ry: 10,
      fill: "#000000",
    },
    v_way00000: {
      id: "v_way00000",
      type: "path",
      d: "M20 80L180 60",
      fill: "none",
      stroke: "#111111",
      strokeWidth: 10,
    },
  },
});
const two = ["v_a0000000", "v_b0000000"];
const shown = (a: VectorAsset, id: string) => shownChildren(a.nodes[id] as Group, a);

describe("blends", () => {
  it("needs two shapes; one line more is the way to go", () => {
    expect(blendParts(asset(), ["v_a0000000"])).toBeNull();
    expect(blendParts(asset(), two)).toMatchObject({ shapes: two, line: null });
    expect(blendParts(asset(), [...two, "v_way00000"])).toMatchObject({ line: "v_way00000" });
    const parts = blendParts(asset(), two)!;
    expect(goodSteps(asset(), parts)).toBe(5);
  });

  it("lays shapes along a line, also inside a moved group", () => {
    const { asset: a, ids } = makeBlend(asset(), blendParts(asset(), [...two, "v_way00000"])!, 3);
    const id = ids[0]!;
    expect(a.nodes.v_way00000).toBeUndefined();
    const centre = (n: VectorNode, of = a) => {
      const b = bounds(n, of)!;
      return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];
    };
    expect(shown(a, id).map((n) => centre(n))).toEqual([
      [20, 80],
      [60, 75],
      [100, 70],
      [140, 65],
      [180, 60],
    ]);
    // Skewing works the transform into the shapes; the line goes with them.
    const skewed = transformNodes(a, [id], [1, 0, 0.5, 1, 0, 0]);
    expect(centre(shown(skewed, id)[2]!, skewed)).toEqual([135, 70]);

    const straight = makeBlend(asset(), blendParts(asset(), two)!, 1);
    const moved = transformNodes(straight.asset, straight.ids, [1, 0, 0, 1, 30, 40]);
    const later = followLine(moved, straight.ids[0]!, "v_way00000").asset;
    const box = assetBounds(later)!;
    expect([Math.round(box.x), Math.round(box.x + box.width)]).toEqual([10, 190]);
  });

  it("expands to plain shapes with real colours, and goes away again", () => {
    const { asset: a, ids } = makeBlend(asset(), blendParts(asset(), two)!, 2);
    const id = ids[0]!;
    const out = expandBlend(a, id, () => "#FF0000");
    const group = out.nodes[id] as Group;
    expect(group.blend).toBeUndefined();
    expect(group.children).toHaveLength(4);
    expect(out.nodes[group.children[1]!]!.fill).toBe("#AA0000");
    expect(assetBounds(out)).toEqual(assetBounds(a));
    const back = ungroupNodes(a, [id]).asset;
    expect(Object.keys(back.nodes).sort()).toEqual(Object.keys(asset().nodes).sort());
    expect(shown(reverseBlend(withSteps(a, id, 5), id), id)).toHaveLength(7);
  });
});

describe("brushes", () => {
  it("expand to shapes in place; a filled shape keeps its area", () => {
    const base = asset();
    const motif = {
      width: 10,
      height: 10,
      parts: [{ d: "M0 0L10 0L5 10Z", fill: "#00FF00" as const }],
    };
    const brush = newBrush("pattern", undefined, { key: "here:x", label: "x", motif });
    base.nodes.v_way00000 = { ...base.nodes.v_way00000!, brush, fill: "#0000FF", opacity: 0.5 };
    const out = expandLine(base, "v_way00000");
    const group = out.nodes.v_way00000 as Group;
    expect(group).toMatchObject({ type: "group", opacity: 0.5 });
    const [area, line] = group.children.map((c) => out.nodes[c]!);
    expect(area).toMatchObject({ fill: "#0000FF", stroke: "none" });
    expect(area!.brush).toBeUndefined();
    expect(line).toMatchObject({ type: "path", fill: "#00FF00" });
    expect(out.rootIds).toEqual(base.rootIds);
  });
});
