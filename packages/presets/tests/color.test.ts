import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkPalette, contrastRatio, meetsContrast, paletteFromBrandColor } from "../src/index.ts";

const hex6 = fc
  .tuple(
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
  )
  .map(([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`);

describe("contrast maths (WCAG 2.x)", () => {
  it("matches reference pairs", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#fff", "#fff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
  });
  it("applies level thresholds", () => {
    expect(meetsContrast("#777", "#fff", "AA")).toBe(false);
    expect(meetsContrast("#777", "#fff", "AA-large")).toBe(true);
    expect(meetsContrast("#767676", "#fff", "AA")).toBe(true);
    expect(meetsContrast("#767676", "#fff", "AAA")).toBe(false);
    expect(meetsContrast("#000", "#fff", "AAA")).toBe(true);
  });
  it("rejects malformed colours", () => {
    expect(() => contrastRatio("red", "#fff")).toThrow(RangeError);
  });
});

describe("paletteFromBrandColor", () => {
  it("always passes checkPalette (property)", () => {
    fc.assert(
      fc.property(hex6, fc.constantFrom("light", "dark" as const), (hex, mode) => {
        const colors = paletteFromBrandColor(hex, mode as "light" | "dark");
        for (const c of checkPalette(colors))
          expect(c.ok, `${hex} ${mode} ${c.role} ${c.ratio}`).toBe(true);
        for (const v of Object.values(colors)) expect(v).toMatch(/^#[0-9A-F]{6}$/);
        expect(colors.accent).toBe(hex.toUpperCase());
      }),
      { numRuns: 500 },
    );
  });
  it("is deterministic and mode-aware", () => {
    const a = paletteFromBrandColor("#3d5afe", "light");
    expect(paletteFromBrandColor("#3d5afe", "light")).toEqual(a);
    const d = paletteFromBrandColor("#3d5afe", "dark");
    expect(contrastRatio(a.bg, "#fff")).toBeLessThan(contrastRatio(d.bg, "#fff"));
  });
  it("handles extremes", () => {
    for (const hex of ["#000000", "#ffffff", "#808080", "#ff0000", "#ffff00", "#00ffff"]) {
      for (const mode of ["light", "dark"] as const) {
        expect(checkPalette(paletteFromBrandColor(hex, mode)).every((c) => c.ok)).toBe(true);
      }
    }
  });
});
