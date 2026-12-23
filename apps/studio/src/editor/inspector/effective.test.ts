import { describe, expect, it } from "vitest";
import { effectiveText, toHex } from "./effective.ts";

const css = (values: Record<string, string>) => ({
  getPropertyValue: (name: string) => values[name] ?? "",
});

describe("values read from the canvas", () => {
  it("shows sizes, ratios and names the way the fields write them", () => {
    const heading = css({
      "font-size": "64px",
      "line-height": "67.2px",
      "letter-spacing": "-1.28px",
      "font-weight": "700",
      "text-align": "start",
      width: "880px",
      "row-gap": "normal",
      "grid-template-columns": "100px 100px 100px",
    });
    expect(effectiveText("fontSize", heading)).toBe("64");
    expect(effectiveText("lineHeight", heading)).toBe("1.05");
    expect(effectiveText("letterSpacing", heading)).toBe("-0.02");
    expect(effectiveText("fontWeight", heading)).toBe("700");
    expect(effectiveText("textAlign", heading)).toBe("left");
    expect(effectiveText("width", heading)).toBe("880");
    expect(effectiveText("rowGap", heading)).toBe("0");
    expect(effectiveText("gridColumns", heading)).toBe("3");
    expect(effectiveText("maxWidth", heading)).toBeUndefined();
  });

  it("turns browser colours into hex", () => {
    expect(toHex("rgb(17, 17, 20)")).toBe("#111114");
    expect(toHex("rgba(255, 0, 0, 0.5)")).toBe("#ff000080");
    expect(toHex("rgb(255 0 0 / 50%)")).toBe("#ff000080");
    expect(toHex("rgba(0, 0, 0, 0)")).toBe("transparent");
    expect(toHex("color(srgb 1 0 0)")).toBeUndefined();
  });
});
