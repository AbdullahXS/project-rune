import { describe, expect, it } from "vitest";
import { type Drafting, DraftingSchema, type Operation, type VectorAsset } from "../src/index.ts";
import { fixture, strictCommit } from "./helpers.ts";

const drafting: Drafting = {
  unit: "mm",
  precision: 1,
  scale: 1,
  origin: [0, 0],
  textHeight: 2.5,
  layers: [{ id: "l_a", name: "A", color: "#111111", width: 0.5, line: "solid" }],
  entities: { e_line001: { id: "e_line001", layer: "l_a", type: "line", a: [0, 0], b: [10, 0] } },
};
const path = (id: string, d: string) =>
  ({ id, type: "path", d, stroke: "#111111", fill: "none" }) as const;
const asset: VectorAsset = {
  id: "a_drawing00001",
  kind: "vector",
  name: "Plan",
  viewBox: [0, 0, 100, 100],
  nodes: { v_one001: path("v_one001", "M0 0L10 0") },
  rootIds: ["v_one001"],
  origin: "generated",
  drafting,
};
const update = (params: object): Operation =>
  ({
    type: "drafting.update",
    params: {
      assetId: asset.id,
      set: [],
      remove: [],
      art: { set: [], remove: [], rootIds: ["v_one001"], viewBox: [0, 0, 100, 100] },
      ...params,
    },
  }) as Operation;

describe("drafting.update", () => {
  const { doc } = fixture();
  const added = strictCommit(doc, [{ type: "asset.add", params: { asset } }], "user");
  if (!added.ok) throw new Error("no asset");
  const at = added.doc;

  it("changes shapes, settings and artwork together, and undoes them together", () => {
    const { entities: _, ...sheet } = drafting;
    const line = { id: "e_line002", layer: "l_a", type: "line", a: [0, 0], b: [0, 1e9] };
    const r = strictCommit(
      at,
      [
        update({
          sheet: { ...sheet, unit: "ft", precision: 4 },
          set: [line],
          remove: ["e_line001"],
          art: {
            set: [path("v_two001", "M0 0L0 9")],
            remove: ["v_one001"],
            rootIds: ["v_two001"],
            viewBox: [0, 0, 5, 9],
          },
        }),
      ],
      "user",
    );
    if (!r.ok) throw new Error(r.error.message);
    const now = r.doc.assets[asset.id] as VectorAsset;
    expect(Object.keys(now.drafting?.entities ?? {})).toEqual(["e_line002"]);
    expect(now.drafting?.unit).toBe("ft");
    expect(Object.keys(now.nodes)).toEqual(["v_two001"]);
  });

  it("refuses what would leave a broken drawing", () => {
    const bad = [
      update({ assetId: "a_nothing00001" }),
      update({
        set: [{ id: "e_line003", layer: "l_a", type: "line", a: [0, 0], b: [Number.NaN, 0] }],
      }),
      update({ set: [{ id: "e_line003", layer: "l_a", type: "line", a: [0, 0], b: [2e9, 0] }] }),
      update({
        art: { set: [], remove: ["v_one001"], rootIds: ["v_one001"], viewBox: [0, 0, 1, 1] },
      }),
    ];
    for (const op of bad) expect(strictCommit(at, [op], "user").ok).toBe(false);
  });

  it("is only for people, not for generated changes", () => {
    expect(strictCommit(at, [update({})], "ai").ok).toBe(false);
  });

  it("bounds what a file may hold", () => {
    const entities = Object.fromEntries(
      Array.from({ length: 20_001 }, (_, i) => {
        const id = `e_${String(i).padStart(6, "0")}`;
        return [id, { id, layer: "l_a", type: "circle", c: [0, 0], r: 1 }];
      }),
    );
    expect(DraftingSchema.safeParse({ ...drafting, entities }).success).toBe(false);
  });
});
