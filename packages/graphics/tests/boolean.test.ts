import {
  sequentialIds,
  type VectorAsset,
  VectorAssetSchema,
  type VectorNode,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { booleanShapes } from "../src/boolean.ts";
import { assetBounds, hitTest } from "../src/index.ts";

const drawing = (...nodes: VectorNode[]): VectorAsset => ({
  id: "a_drawing0001",
  kind: "vector",
  name: "D",
  viewBox: [0, 0, 100, 100],
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  rootIds: nodes.map((n) => n.id),
  origin: "drawn",
});
const square: VectorNode = {
  id: "v_square00001",
  type: "rect",
  x: 0,
  y: 0,
  width: 60,
  height: 60,
  fill: "#112233",
};
const circle: VectorNode = {
  id: "v_circle00001",
  type: "ellipse",
  cx: 60,
  cy: 60,
  rx: 20,
  ry: 20,
  fill: "#ff0000",
};
const inner: VectorNode = { ...circle, cx: 30, cy: 30, rx: 10, ry: 10 };

const run = (asset: VectorAsset, kind: Parameters<typeof booleanShapes>[2]) => {
  const result = booleanShapes(asset, asset.rootIds, kind, sequentialIds("bool"));
  if (!result.ok) throw new Error(result.reason);
  expect(VectorAssetSchema.safeParse(result.asset).success).toBe(true);
  expect(result.asset.rootIds).toEqual([result.id]);
  const filled = (x: number, y: number) => hitTest(result.asset, { x, y }, 0.01) === result.id;
  return { ...result, filled, node: result.asset.nodes[result.id]! };
};

describe("booleanShapes", () => {
  it("unites, keeping curves and the paint of the lower shape", () => {
    const r = run(drawing(square, circle), "union");
    expect(r.node.fill).toBe("#112233");
    expect(r.node.type === "path" && r.node.d).toContain("C");
    expect(assetBounds(r.asset)).toMatchObject({ x: 0, y: 0, width: 80, height: 80 });
    expect([r.filled(10, 10), r.filled(70, 70), r.filled(55, 55), r.filled(78, 10)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("subtracts, intersects and excludes", () => {
    const cut = run(drawing(square, circle), "subtract");
    expect([cut.filled(10, 10), cut.filled(55, 55), cut.filled(70, 70)]).toEqual([
      true,
      false,
      false,
    ]);
    const both = run(drawing(square, circle), "intersect");
    expect([both.filled(10, 10), both.filled(55, 55), both.filled(70, 70)]).toEqual([
      false,
      true,
      false,
    ]);
    const either = run(drawing(square, circle), "exclude");
    expect([either.filled(10, 10), either.filled(55, 55), either.filled(70, 70)]).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("cuts a hole and keeps it", () => {
    const r = run(drawing(square, inner), "subtract");
    expect([r.filled(5, 5), r.filled(30, 30)]).toEqual([true, false]);
  });

  it("says why nothing can be done", () => {
    const apart = { ...circle, cx: 90, cy: 90, rx: 5, ry: 5 };
    expect(booleanShapes(drawing(square, apart), [square.id, apart.id], "intersect")).toEqual({
      ok: false,
      reason: expect.stringContaining("overlap"),
    });
    const line: VectorNode = { id: "v_line00000001", type: "line", x1: 0, y1: 0, x2: 9, y2: 9 };
    expect(booleanShapes(drawing(square, line), [square.id, line.id], "union").ok).toBe(false);
  });
});
