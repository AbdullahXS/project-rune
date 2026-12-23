import type { VectorAsset } from "@rune/document";
import { createShape, rotation, scaling, translation } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { fitInto } from "./library.ts";
import {
  addNode,
  addPointAfter,
  alignNodes,
  anchorsOf,
  assetUses,
  convertToPath,
  distributeNodes,
  duplicateNodes,
  groupNodes,
  nodeBounds,
  type PathNode,
  penPath,
  removeNodes,
  reorder,
  setStyle,
  transformNodes,
  ungroupNodes,
  withAnchors,
} from "./model.ts";

const rect = (id: string, x: number, y = 0) =>
  ({ id, type: "rect", x, y, width: 10, height: 10, fill: "#000000" }) as const;

const asset = (...xs: number[]): VectorAsset =>
  xs.reduce<VectorAsset>((a, x, i) => addNode(a, rect(`v_${i}`, x, i * 20)), {
    id: "a_1",
    kind: "vector",
    name: "Test",
    viewBox: [0, 0, 100, 100],
    nodes: {},
    rootIds: [],
    origin: "drawn",
  });

const box = (a: VectorAsset, id: string) => {
  const r = nodeBounds(a, id)!;
  return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 1000) / 1000);
};

describe("vector model", () => {
  it("moves and scales without changing the geometry", () => {
    const moved = transformNodes(asset(0), ["v_0"], translation(5, 6));
    expect(box(moved, "v_0")).toEqual([5, 6, 10, 10]);
    expect(moved.nodes.v_0).toMatchObject({ x: 0, transform: { x: 5, y: 6 } });
    const back = transformNodes(moved, ["v_0"], translation(-5, -6));
    expect(back.nodes.v_0?.transform).toBeUndefined();
    expect(box(transformNodes(asset(0), ["v_0"], scaling(2, 3)), "v_0")).toEqual([0, 0, 20, 30]);
  });

  it("bakes a skew into a path that keeps the shape", () => {
    const turned = transformNodes(asset(0), ["v_0"], rotation(45));
    const skewed = transformNodes(turned, ["v_0"], scaling(2, 1));
    expect(skewed.nodes.v_0?.type).toBe("path");
    const [x, , width] = box(skewed, "v_0");
    expect(width).toBeCloseTo(2 * 10 * Math.SQRT2, 2);
    expect(x).toBeCloseTo(-10 * Math.SQRT2, 2);
  });

  it("groups and ungroups without moving anything", () => {
    const start = asset(0, 30, 60);
    const grouped = groupNodes(start, ["v_0", "v_2"], "v_g");
    expect(grouped.asset.rootIds).toEqual(["v_1", "v_g"]);
    const moved = setStyle(transformNodes(grouped.asset, ["v_g"], translation(5, 0)), ["v_g"], {
      opacity: 0.5,
    });
    const free = ungroupNodes(moved, ["v_g"]);
    expect(free.ids).toEqual(["v_0", "v_2"]);
    expect(free.asset.nodes.v_g).toBeUndefined();
    expect(box(free.asset, "v_0")).toEqual([5, 0, 10, 10]);
    expect(box(free.asset, "v_2")).toEqual([65, 40, 10, 10]);
    expect(free.asset.nodes.v_0?.opacity).toBe(0.5);
  });

  it("duplicates, reorders and deletes whole groups", () => {
    const grouped = groupNodes(asset(0, 30), ["v_0", "v_1"], "v_g").asset;
    let n = 0;
    const copy = duplicateNodes(grouped, ["v_g"], { x: 1, y: 1 }, () => `v_c${n++}`);
    expect(Object.keys(copy.asset.nodes)).toHaveLength(6);
    expect(box(copy.asset, copy.ids[0]!)).toEqual([1, 1, 40, 30]);
    expect(reorder(copy.asset, copy.ids, "back").rootIds).toEqual([copy.ids[0], "v_g"]);
    const left = removeNodes(copy.asset, ["v_g"]);
    expect(Object.keys(left.nodes)).toHaveLength(3);
    expect(left.rootIds).toEqual(copy.ids);
  });

  it("steps one shape forward and backward", () => {
    const a = asset(0, 20, 40);
    expect(reorder(a, ["v_0"], "forward").rootIds).toEqual(["v_1", "v_0", "v_2"]);
    expect(reorder(a, ["v_2"], "backward").rootIds).toEqual(["v_0", "v_2", "v_1"]);
    expect(reorder(a, ["v_2"], "forward").rootIds).toEqual(a.rootIds);
  });

  it("aligns one shape to the frame and several to each other, and distributes", () => {
    expect(box(alignNodes(asset(5), ["v_0"], "right"), "v_0")[0]).toBe(90);
    const many = asset(0, 15, 80);
    const left = alignNodes(many, many.rootIds, "left");
    expect(many.rootIds.map((id) => box(left, id)[0])).toEqual([0, 0, 0]);
    const spread = distributeNodes(many, many.rootIds, "horizontal");
    expect(box(spread, "v_1")[0]).toBe(40);
  });

  it("converts shapes to editable paths and edits their points", () => {
    const path = convertToPath(asset(0), ["v_0"]);
    const node = path.nodes.v_0 as PathNode;
    expect(node).toMatchObject({ type: "path", fill: "#000000" });
    const points = anchorsOf(node);
    expect(points[0]?.anchors).toHaveLength(4);
    const more = withAnchors(path, "v_0", addPointAfter(points, 0, 3));
    expect(anchorsOf(more.nodes.v_0 as PathNode)[0]?.anchors).toHaveLength(5);
    expect(withAnchors(path, "v_0", [{ anchors: [], closed: false }]).rootIds).toEqual([]);
  });

  it("writes pen paths with curves", () => {
    expect(
      penPath(
        [
          { x: 0, y: 0, smooth: false },
          { x: 10, y: 0, smooth: true, in: { x: 5, y: 5 } },
        ],
        false,
      ),
    ).toMatch(/^M ?0[ ,]0 ?C/);
  });

  it("places library artwork in the middle of the frame", () => {
    const added = fitInto(asset(), createShape("star"));
    const [x, y, w, h] = box(added.asset, added.id) as [number, number, number, number];
    expect(x + w / 2).toBeCloseTo(50, 0);
    expect(y + h / 2).toBeCloseTo(50, -1);
    expect(Math.max(w, h)).toBeLessThanOrEqual(50.01);
  });

  it("counts how often an asset is used", () => {
    const nodes = {
      a: { props: { assetId: "a_1" } },
      b: { props: { overrides: { x: { assetId: "a_1" } } } },
      c: { props: { assetId: "a_2" } },
      d: { props: { label: "", icon: { assetId: "a_1" } } },
    };
    expect(assetUses({ nodes }, "a_1")).toBe(3);
  });
});
