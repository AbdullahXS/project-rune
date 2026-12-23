import { createDocument, createId, sequentialIds, type VectorAsset } from "@rune/document";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { type LiveShape, readShape, refit, reshape, shapeAsset } from "./live-shape.ts";
import { pickAt, stepInto } from "./pick.ts";
import { placeBar } from "./QuickBar.tsx";
import { scaleOps } from "./scale-node.ts";
import { assetOps } from "./shape-ops.ts";

const look = { fill: "#ff0000", stroke: "#000000", strokeWidth: 2 };
const SHAPES: LiveShape[] = [
  { kind: "rectangle", radius: 12 },
  { kind: "ellipse" },
  { kind: "polygon", sides: 7 },
  { kind: "star", points: 6, inner: 40 },
  { kind: "line", from: { x: 0, y: 0 }, to: { x: 1, y: 1 } },
  { kind: "arrow", from: { x: 0, y: 1 }, to: { x: 1, y: 0 } },
];
const only = (asset: VectorAsset) => Object.values(asset.nodes)[0]!;

describe("drawn shapes", () => {
  it.each(SHAPES)("$kind can be read back, also after resizing", (shape) => {
    const asset = shapeAsset(shape, 200, 100, look);
    expect(readShape(asset)).toEqual(shape);
    const bigger = refit(asset, 400, 300)!;
    expect(bigger.viewBox).toEqual([0, 0, 400, 300]);
    expect(readShape(bigger)).toEqual(shape);
    expect(only(bigger).strokeWidth).toBe(2);
  });
  it("changes its numbers and keeps its paint", () => {
    const star = shapeAsset({ kind: "star", points: 5, inner: 45 }, 100, 100, look);
    const next = reshape(star, { kind: "star", points: 9, inner: 70 });
    expect(readShape(next)).toEqual({ kind: "star", points: 9, inner: 70 });
    expect(only(next).fill).toBe("#ff0000");
  });
});

function setup() {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const store = createEditorStore({ doc, save: async () => {}, now: () => 1 });
  const root = doc.pages[doc.pageOrder[0]!]!.rootId;
  const asset = shapeAsset({ kind: "rectangle", radius: 10 }, 100, 50, look);
  const ids = { section: createId("n"), group: createId("n"), a: createId("n"), b: createId("n") };
  const free = { position: "absolute", left: 10, top: 10, width: 100, height: 50 };
  const result = store.getState().dispatch(
    [
      { type: "asset.add", params: { asset } },
      {
        type: "node.insert",
        params: {
          parentId: root,
          node: {
            id: ids.section,
            type: "section",
            children: [
              {
                id: ids.group,
                type: "frame",
                style: { base: { ...free, width: 300, borderWidth: 2, paddingTop: 8 } },
                children: [
                  {
                    id: ids.a,
                    type: "vector",
                    props: { assetId: asset.id },
                    style: { base: free },
                  },
                  {
                    id: ids.b,
                    type: "text",
                    props: { text: "x" },
                    style: { base: { ...free, fontSize: 20 } },
                  },
                ],
              },
            ],
          },
        },
      },
    ],
    { label: "i" },
  );
  if (!result.ok) throw new Error(result.error.message);
  return { store, ids, asset };
}

describe("scaling an element", () => {
  it("takes sizes, strokes, text, corners and children along", () => {
    const { store, ids, asset } = setup();
    const ops = scaleOps(store.getState().doc, ids.group, 2, () => 16);
    expect(store.getState().dispatch(ops, { label: "Scale" }).ok).toBe(true);
    const { nodes, assets } = store.getState().doc;
    expect(nodes[ids.group]!.style.base).toMatchObject({
      width: 600,
      borderWidth: 4,
      paddingTop: 16,
    });
    expect(nodes[ids.b]!.style.base).toMatchObject({ left: 20, fontSize: 40 });
    const scaled = assets[asset.id] as VectorAsset;
    expect(scaled.viewBox).toEqual([0, 0, 200, 100]);
    expect(only(scaled).strokeWidth).toBe(4);
    expect(readShape(scaled)).toEqual({ kind: "rectangle", radius: 20 });
  });
  it("gives a copy its own artwork before changing it", () => {
    const { store, ids, asset } = setup();
    const newId = createId("n");
    store
      .getState()
      .dispatch([{ type: "node.duplicate", params: { nodeId: ids.a, newId } }], { label: "d" });
    const { doc } = store.getState();
    expect(assetOps(doc, ids.a, asset).map((o) => o.type)).toEqual([
      "asset.add",
      "node.updateProps",
    ]);
  });
});

describe("groups", () => {
  it("are taken whole until entered", () => {
    const { store, ids } = setup();
    const { doc } = store.getState();
    expect(pickAt(doc, ids.a, null)).toBe(ids.group);
    expect(stepInto(doc, ids.a, ids.group)).toBe(ids.a);
    expect(pickAt(doc, ids.b, ids.a)).toBe(ids.b);
  });
});

describe("the quick bar", () => {
  const bar = { w: 200, h: 36 };
  const area = { w: 1000, h: 700 };
  const box = { x: 400, y: 300, w: 100, h: 100 };
  const covers = (at: { left: number; top: number }, b: typeof box) =>
    at.left < b.x + b.w && at.left + bar.w > b.x && at.top < b.y + b.h && at.top + bar.h > b.y;
  it("never covers the selection", () => {
    for (const b of [box, { ...box, y: 10 }, { ...box, y: 5, h: 690 }, { ...box, x: 0 }]) {
      expect(covers(placeBar(b, bar, area)!, b)).toBe(false);
    }
  });
  it("goes below when it would lie on other content above, and stays above when both are taken", () => {
    const above = placeBar(box, bar, area)!;
    expect(above.top).toBeLessThan(box.y);
    expect(placeBar(box, bar, area, (at) => at.top < box.y)!.top).toBeGreaterThan(box.y + box.h);
    expect(placeBar(box, bar, area, () => true)).toEqual(above);
  });
  it("is away when nothing is free or the selection is out of view", () => {
    expect(placeBar({ x: 0, y: 0, w: 1000, h: 700 }, bar, area)).toBeNull();
    expect(placeBar({ ...box, x: 1200 }, bar, area)).toBeNull();
  });
});
