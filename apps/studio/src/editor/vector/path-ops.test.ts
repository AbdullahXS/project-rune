import { type VectorAsset, VectorAssetSchema, type VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  anchorsFrom,
  endAt,
  extendPath,
  joinPaths,
  reverseAnchors,
  splitPath,
} from "./path-ops.ts";

const path = (id: string, d: string): VectorNode => ({ id, type: "path", d, stroke: "#000000" });
const drawing = (...nodes: VectorNode[]): VectorAsset => ({
  id: "a_drawing0001",
  kind: "vector",
  name: "D",
  viewBox: [0, 0, 100, 100],
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  rootIds: nodes.map((n) => n.id),
  origin: "drawn",
});
const d = (asset: VectorAsset, id: string) => (asset.nodes[id] as { d: string }).d;
const A = "v_first000001";
const B = "v_second00001";

describe("path operations", () => {
  it("continues an open path from either end", () => {
    const asset = drawing(path(A, "M0 0L10 0"));
    const start = endAt(asset, null, { x: 0.5, y: 0 }, 2)!;
    expect(start).toEqual({ id: A, subpath: 0, end: "start" });
    const next = extendPath(
      asset,
      start,
      [...anchorsFrom(asset, start), { x: 0, y: 10, smooth: false }],
      false,
    );
    expect(d(next, A)).toBe("M10 0L0 0L0 10");
  });

  it("respects the transform of the shape it continues", () => {
    const node = {
      ...path(A, "M0 0L10 0"),
      transform: { x: 5, y: 5, rotate: 0, scaleX: 2, scaleY: 2 },
    };
    const asset = drawing(node);
    const end = endAt(asset, null, { x: 25, y: 5 }, 1)!;
    const next = extendPath(
      asset,
      end,
      [...anchorsFrom(asset, end), { x: 25, y: 25, smooth: false }],
      false,
    );
    expect(d(next, A)).toBe("M0 0L10 0L10 10");
  });

  it("joins two paths at their closest ends and closes a single one", () => {
    const two = drawing(path(A, "M0 0L10 0"), path(B, "M30 0L12 0"));
    const joined = joinPaths(two, [A, B])!;
    expect(joined.rootIds).toEqual([A]);
    expect(d(joined, A)).toBe("M0 0L10 0L12 0L30 0");
    const closed = joinPaths(drawing(path(A, "M0 0L10 0L10 10")), [A])!;
    expect(d(closed, A)).toBe("M0 0L10 0L10 10Z");
    expect(VectorAssetSchema.safeParse(joined).success).toBe(true);
  });

  it("reverses curves and arcs without changing their shape", () => {
    const asset = drawing(path(A, "M0 0C0 5 5 10 10 10A5 5 0 0 1 20 10"));
    const anchors = anchorsFrom(asset, { id: A, subpath: 0, end: "end" });
    const back = extendPath(
      asset,
      { id: A, subpath: 0, end: "start" },
      reverseAnchors(anchors),
      false,
    );
    expect(d(back, A)).toBe("M20 10A5 5 0 0 0 10 10C5 10 0 5 0 0");
  });

  it("splits open paths in two and opens closed ones", () => {
    const cut = splitPath(drawing(path(A, "M0 0L10 0L20 0")), A, { subpath: 0, anchor: 1 })!;
    expect(cut.ids).toHaveLength(2);
    expect(d(cut.asset, cut.ids[0]!)).toBe("M0 0L10 0");
    expect(d(cut.asset, cut.ids[1]!)).toBe("M10 0L20 0");
    const opened = splitPath(drawing(path(A, "M0 0L10 0L10 10Z")), A, { subpath: 0, anchor: 1 })!;
    expect(d(opened.asset, A)).toBe("M10 0L10 10L0 0L10 0");
    expect(splitPath(drawing(path(A, "M0 0L10 0")), A, { subpath: 0, anchor: 0 })).toBeNull();
  });
});
