import { defaultDNA } from "@rune/document";
import { describe, expect, it } from "vitest";
import { compileTokens, googleFontsHref, tokenVar } from "../src/index.ts";

describe("compileTokens", () => {
  const css = compileTokens(defaultDNA());
  it("emits a :root block with every group", () => {
    expect(css.startsWith(":root{\n")).toBe(true);
    expect(css).toContain("--color-accent:#3D5AFE;");
    expect(css).toContain("--color-onAccent:#FFFFFF;");
    expect(css).toContain("--space-md:16px;");
    expect(css).toContain("--radius-full:9999px;");
    expect(css).toContain("--shadow-sm:0px 1px 2px 0px #1012170F;");
    expect(css).toContain("--shadow-lg:0px 12px 32px -4px #10121726;");
    expect(css).toContain('--font-body:"Inter", sans-serif;');
    expect(css).toContain("--duration-base:300ms;");
    expect(css).toContain("--easing-standard:cubic-bezier(0.2, 0, 0, 1);");
  });
  it("expands text tokens with defaults", () => {
    expect(css).toContain("--text-h1-font:var(--font-display);");
    expect(css).toContain("--text-h1-size:48px;");
    expect(css).toContain("--text-h1-line:1.1;");
    expect(css).toContain("--text-h1-weight:700;");
    expect(css).toContain("--text-h1-tracking:-0.015em;");
    expect(css).toContain("--text-h1-transform:none;");
    expect(css).toContain("--text-label-transform:uppercase;");
    expect(css).toContain("--text-body-tracking:0em;");
  });
  it("is deterministic", () => {
    expect(compileTokens(defaultDNA())).toBe(css);
  });
  it("tokenVar", () => {
    expect(tokenVar("color.accent")).toBe("var(--color-accent)");
    expect(tokenVar("nope")).toBeNull();
  });
});

describe("googleFontsHref", () => {
  it("merges, dedupes and sorts", () => {
    expect(googleFontsHref(defaultDNA())).toBe(
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400&display=swap",
    );
  });
  it("returns null without google fonts", () => {
    const dna = defaultDNA();
    for (const f of Object.values(dna.font)) f.source = "system";
    expect(googleFontsHref(dna)).toBeNull();
  });
});
