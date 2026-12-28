import { describe, expect, it } from "vitest";
import { ImageAssetSchema, VectorAssetSchema } from "../src/schema/assets.ts";
import { NODE_PROPS_SCHEMAS } from "../src/schema/nodes.ts";

const image = (props: object) =>
  NODE_PROPS_SCHEMAS.image.safeParse({ assetId: null, ...props }).success;

describe("picture props", () => {
  it("accepts a crop inside the picture, flips and quarter turns", () => {
    expect(image({})).toBe(true);
    expect(image({ crop: { x: 0.1, y: 0.2, width: 0.9, height: 0.8 } })).toBe(true);
    expect(image({ crop: { x: 0, y: 0, width: 1, height: 1 } })).toBe(true);
    expect(image({ flip: { horizontal: true }, turn: 270 })).toBe(true);
  });

  it.each([
    { x: 0, y: 0, width: 0, height: 1 },
    { x: 0, y: 0, width: 1, height: 0 },
    { x: 0, y: 0, width: -0.5, height: 1 },
    { x: -0.1, y: 0, width: 0.5, height: 0.5 },
    { x: 0.6, y: 0, width: 0.5, height: 1 },
    { x: 0, y: 0.5, width: 1, height: 0.6 },
  ])("rejects the crop %o", (crop) => {
    expect(image({ crop })).toBe(false);
  });

  it("rejects other turns", () => {
    for (const turn of [0, 45, 360, -90]) expect(image({ turn })).toBe(false);
  });
});

describe("adjusted pictures and live shapes", () => {
  const storage = {
    key: "local/x",
    mime: "image/png",
    bytes: 10,
    width: 4,
    height: 4,
    sha256: "a".repeat(64),
  };
  const adjusted = (adjust: object) =>
    ImageAssetSchema.safeParse({
      id: "a_picture00001",
      kind: "image",
      name: "P",
      origin: "upload",
      storage,
      edit: { source: "a_picture00002", adjust },
    }).success;

  it("keeps corrections within bounds and rejects anything else", () => {
    expect(adjusted({ exposure: 40, grain: 10 })).toBe(true);
    expect(adjusted({ duotone: { dark: "#000000", light: "#ffffff", amount: 100 } })).toBe(true);
    expect(adjusted({ cutout: { color: "#ffffff", tolerance: 5, soft: 0, edges: true } })).toBe(
      true,
    );
    expect(adjusted({ mask: { asset: "a_picture00003" } })).toBe(true);
    for (const bad of [
      { mask: "a_picture00003" },
      { mask: { asset: "../x" } },
      { exposure: 101 },
      { grain: -1 },
      { filter: "url(#x)" },
      { duotone: { dark: "red;}", light: "#ffffff", amount: 100 } },
    ]) {
      expect(adjusted(bad)).toBe(false);
    }
    expect(image({ straighten: 12.5 })).toBe(true);
    expect(image({ straighten: 60 })).toBe(false);
  });

  const drawing = (extra: object, group: object = {}) =>
    VectorAssetSchema.safeParse({
      id: "a_vector000001",
      kind: "vector",
      name: "V",
      origin: "drawn",
      viewBox: [0, 0, 10, 10],
      rootIds: ["v_group00001"],
      nodes: {
        v_group00001: { id: "v_group00001", type: "group", children: ["v_path000001"], ...group },
        v_path000001: { id: "v_path000001", type: "path", d: "M0 0L10 10", ...extra },
      },
    }).success;

  it("bounds dashes, line ends and repeats, and still opens older drawings", () => {
    expect(drawing({})).toBe(true);
    expect(drawing({ strokeDash: [4, 2], strokeEnd: "arrow", strokeEndSize: 3 })).toBe(true);
    expect(drawing({ strokeDash: [-1] })).toBe(false);
    expect(drawing({ strokeDash: [] })).toBe(false);
    expect(drawing({ strokeEnd: "url(#m)" })).toBe(false);
    expect(drawing({ strokeEndSize: 500 })).toBe(false);
    expect(drawing({}, { repeat: { kind: "radial", count: 1e9, radius: 10, sweep: 360 } })).toBe(
      false,
    );
  });
});
