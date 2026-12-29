import { describe, expect, it } from "vitest";
import { inSpace, paletteColour } from "./space.ts";

describe("colours of a picture in Display P3", () => {
  it("brings the colours of commands over and nothing else", () => {
    expect(inSpace("display-p3", "fill", ["#ff0000", { opacity: 0.5 }])).toEqual([
      "#ea3323",
      { opacity: 0.5 },
    ]);
    expect(inSpace("srgb", "fill", ["#ff0000"])).toEqual(["#ff0000"]);
    const at = { x: 1, y: 2 };
    expect(inSpace("display-p3", "bucket", [at, "#808080", { tolerance: 3 }])).toEqual([
      at,
      "#808080",
      { tolerance: 3 },
    ]);
    const stops = [{ at: 0, color: "#ff0000", alpha: 0.4 }];
    expect(inSpace("display-p3", "gradient", ["linear", at, at, stops, {}])[3]).toEqual([
      { at: 0, color: "#ea3323", alpha: 0.4 },
    ]);
    const [, tool] = inSpace("display-p3", "strokeStart", [
      {},
      { kind: "paint", color: [1, 0, 0] },
      {},
    ]);
    expect((tool as { color: number[] }).color[0]).toBeCloseTo(234 / 255, 2);
    expect(inSpace("display-p3", "strokeStart", [{}, { kind: "erase" }, {}])[1]).toEqual({
      kind: "erase",
    });
  });
  it("gives a picked colour back as the palette writes it", () => {
    expect(paletteColour("display-p3", [234, 51, 35])).toMatch(/^#(?:fe|ff)0[0-5]0[0-5]$/);
    expect(paletteColour("srgb", [1, 2, 3])).toBe("#010203");
  });
});
