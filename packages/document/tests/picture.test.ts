import { describe, expect, it } from "vitest";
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
