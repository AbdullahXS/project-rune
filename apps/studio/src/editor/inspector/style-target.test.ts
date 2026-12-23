import type { StyleSet } from "@rune/document";
import { describe, expect, it } from "vitest";
import { sectionsFor } from "./sections.ts";
import { inheritanceChain, resolveStyleValue, resolveTarget } from "./style-target.ts";

describe("resolveTarget", () => {
  it("follows the viewport", () => {
    expect(resolveTarget("desktop", false)).toBe("base");
    expect(resolveTarget("tablet", false)).toBe("tablet");
    expect(resolveTarget("mobile", false)).toBe("mobile");
  });
  it("hover wins at every viewport", () => {
    for (const v of ["desktop", "tablet", "mobile"] as const)
      expect(resolveTarget(v, "hover")).toBe("hover");
  });
});

describe("inheritanceChain", () => {
  it("is desktop-first", () => {
    expect(inheritanceChain("base", "desktop")).toEqual(["base"]);
    expect(inheritanceChain("tablet", "tablet")).toEqual(["tablet", "base"]);
    expect(inheritanceChain("mobile", "mobile")).toEqual(["mobile", "tablet", "base"]);
    expect(inheritanceChain("hover", "tablet")).toEqual(["hover", "tablet", "base"]);
    expect(inheritanceChain("hover", "desktop")).toEqual(["hover", "base"]);
  });
});

describe("resolveStyleValue", () => {
  const style: StyleSet = {
    base: { paddingTop: 10, opacity: 1, width: 100 },
    tablet: { paddingTop: 20 },
    mobile: { width: 50 },
  };
  it("reports set, inherited and unset", () => {
    expect(resolveStyleValue(style, "width", "mobile", "mobile")).toEqual({
      state: "set",
      value: 50,
      source: "mobile",
    });
    expect(resolveStyleValue(style, "paddingTop", "mobile", "mobile")).toEqual({
      state: "inherited",
      value: 20,
      source: "tablet",
    });
    expect(resolveStyleValue(style, "opacity", "mobile", "mobile")).toMatchObject({
      state: "inherited",
      source: "base",
    });
    expect(resolveStyleValue(style, "gap", "mobile", "mobile")).toEqual({ state: "unset" });
  });
  it("does not leak narrower targets upward", () => {
    expect(resolveStyleValue(style, "width", "base", "desktop").value).toBe(100);
    expect(resolveStyleValue(style, "paddingTop", "base", "desktop").value).toBe(10);
  });
  it("hover inherits through the viewport chain", () => {
    expect(resolveStyleValue(style, "paddingTop", "hover", "tablet")).toMatchObject({
      state: "inherited",
      value: 20,
    });
  });
});

describe("sectionsFor", () => {
  it("shows typography only for text-like nodes and layout for containers", () => {
    expect(sectionsFor("heading")).toContain("typography");
    expect(sectionsFor("heading")).not.toContain("layout");
    expect(sectionsFor("frame")).toContain("layout");
    expect(sectionsFor("frame")).not.toContain("typography");
    expect(sectionsFor("image")).not.toContain("typography");
  });
});
