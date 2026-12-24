import { describe, expect, it } from "vitest";
import { appearance, readAppearance } from "./appearance.ts";

describe("appearance", () => {
  it("falls back for anything it does not know", () => {
    const usual = readAppearance(null);
    expect(usual).toEqual({
      size: 100,
      contrast: false,
      still: false,
      safeHues: false,
      largeTargets: false,
      names: false,
    });
    for (const text of ["", "{", "[]", "null", '"x"', '{"size":"900px","contrast":"yes"}']) {
      expect(readAppearance(text)).toEqual(usual);
    }
    expect(readAppearance('{"size":9000}').size).toBe(150);
    expect(readAppearance('{"size":-4,"names":true}')).toMatchObject({ size: 90, names: true });
  });

  it("applies at once and is kept", () => {
    appearance.setState({ size: 125, contrast: true });
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--ui-scale")).toBe("1.25");
    expect(root.dataset.contrast).toBe("more");
    expect(readAppearance(localStorage.getItem("rune.appearance"))).toMatchObject({
      size: 125,
      contrast: true,
    });
    appearance.setState({ size: 100, contrast: false });
    expect(root.style.getPropertyValue("--ui-scale")).toBe("");
    expect(root.dataset.contrast).toBeUndefined();
  });
});
