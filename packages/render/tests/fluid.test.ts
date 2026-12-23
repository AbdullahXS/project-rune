import type { LayerOf, RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { composition, document, layer, shape, text, v } from "../e2e/scene.ts";
import { fluidGrid, nearestStep, openEdges, pressureLevels, thinned } from "../src/fluid/grid.ts";
import { fluidSourceKey } from "../src/fluid/source-key.ts";

describe("the grid", () => {
  it("has square cells, `detail` of them along the longer side", () => {
    expect(fluidGrid(1920, 1080, 384)).toEqual({ cols: 384, rows: 216, cell: 5 });
    expect(fluidGrid(1080, 1920, 384)).toEqual({ cols: 216, rows: 384, cell: 5 });
    // The shorter side ends within its last cell.
    expect(fluidGrid(1000, 333, 100)).toMatchObject({ cols: 100, rows: 34 });
    expect(fluidGrid(16000, 16, 32).rows).toBe(2);
  });

  it("is halved for the pressure until it is small", () => {
    expect(pressureLevels(384, 216)).toEqual([
      [384, 216],
      [192, 108],
      [96, 54],
      [48, 27],
      [24, 14],
      [12, 7],
      [6, 4],
    ]);
    expect(pressureLevels(8, 8)).toEqual([[8, 8]]);
    expect(pressureLevels(512, 2)).toEqual([[512, 2]]);
  });
});

describe("open edges", () => {
  it("hold as far away on a coarse grid as on the finest", () => {
    expect(openEdges(384, 216, 0)).toEqual([1, 1, 1, 1]);
    // Cells of 4: the middle of the first is 2.5 fine cells from where the pressure is 0.
    const [left, top, right] = openEdges(16, 16, 2);
    expect([left, top, right]).toEqual([1.6, 1.6, 1.6]);
    // A coarse grid that reaches past the edge has it closer.
    expect(openEdges(14, 16, 2)[2]).toBe(4);
  });
});

describe("kept states", () => {
  it("start from the latest one not after the step wanted", () => {
    expect(nearestStep(95, [30, 90, 60, 120])).toBe(90);
    expect(nearestStep(20, [30, 60])).toBe(0);
    expect(nearestStep(60, [60])).toBe(60);
  });

  it("are thinned to twice the distance", () => {
    expect(thinned([30, 60, 90, 120, 150], 30)).toEqual([30, 90, 150]);
  });
});

describe("what a flow is made of", () => {
  const source = { id: "u_source00", layerId: "l_word0000" };
  const fluid = (sources: object[]) =>
    ({ ...layer("fluid", { sources }), id: "l_flow0000" }) as LayerOf<"fluid">;
  const word = (content: string, extra: Record<string, unknown> = {}) => ({
    ...text(content, 40, extra),
    id: "l_word0000",
  });
  const keyOf = (doc: RuneDocument) => {
    const comp = doc.compositions?.k_main0000;
    if (!comp) throw new Error("no composition");
    return fluidSourceKey(doc, comp, comp.layers.l_flow0000 as LayerOf<"fluid">).key;
  };
  const of = (flow: LayerOf<"fluid">, ...others: ReturnType<typeof word>[]) =>
    document(composition([flow, ...others]));

  it("is nothing when no layer gives smoke off", () => {
    expect(keyOf(of(fluid([{ id: "u_source00" }]), word("A")))).toBe("");
    expect(keyOf(of(fluid([{ ...source, off: true }]), word("A")))).toBe("");
  });

  it("changes with the source, its parent, the flow's place and the brand", () => {
    const flow = fluid([source]);
    const base = keyOf(of(flow, word("A")));
    expect(keyOf(of(flow, word("A")))).toBe(base);
    expect(keyOf(of(flow, word("B")))).not.toBe(base);
    expect(keyOf(of(flow, word("A", { position: [1, 0] })))).not.toBe(base);
    expect(
      keyOf(of({ ...flow, transform: { ...flow.transform, rotation: v(5) } }, word("A"))),
    ).not.toBe(base);

    const parent = (x: number) => ({
      ...shape([1, 1], null, { position: [x, 0] }),
      id: "l_up000000",
    });
    const child = word("A", { parentId: "l_up000000" });
    expect(keyOf(of(flow, child, parent(0)))).not.toBe(keyOf(of(flow, child, parent(9))));

    const branded = of(flow, word("A"));
    branded.dna = { ...branded.dna, color: { accent: { value: "#000000" } } } as never;
    expect(keyOf(branded)).not.toBe(base);
  });

  it("leaves layers that have nothing to do with it out", () => {
    const flow = fluid([source]);
    const other = (x: number) => ({
      ...shape([1, 1], null, { position: [x, 0] }),
      id: "l_other000",
    });
    expect(keyOf(of(flow, word("A"), other(0)))).toBe(keyOf(of(flow, word("A"), other(9))));
  });
});
