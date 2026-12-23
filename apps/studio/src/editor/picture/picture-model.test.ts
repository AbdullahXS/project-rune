import { describe, expect, it } from "vitest";
import { filterCss, focalPoint, LOOKS, sameFilter, withFilter } from "./picture-model.ts";

describe("picture settings", () => {
  it("stores only what differs from the original", () => {
    expect(withFilter(undefined, "brightness", 1.2)).toEqual({ brightness: 1.2 });
    expect(withFilter({ brightness: 1.2 }, "brightness", 1)).toBeUndefined();
    expect(withFilter({ blur: 2 }, "grayscale", 0)).toEqual({ blur: 2 });
  });

  it("recognises a look and keeps the focal point inside the picture", () => {
    expect(sameFilter(undefined, LOOKS[0]!.filter)).toBe(true);
    expect(sameFilter({ grayscale: 1, contrast: 1.1 }, LOOKS[3]!.filter)).toBe(true);
    expect(filterCss({})).toBe("none");
    expect(focalPoint(-4, 101.6)).toEqual({ x: 0, y: 100 });
  });
});
