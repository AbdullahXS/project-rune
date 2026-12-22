import { createDocument, type StyleProps, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { compilePageCss, compileStyleProps } from "../src/index.ts";

const c = (p: StyleProps) => compileStyleProps(p, {});
const has = (decls: string[], ...expected: string[]) => {
  for (const e of expected) expect(decls).toContain(e);
};

describe("extended style props", () => {
  it("compiles text wrapping and list props", () => {
    has(
      c({
        overflowWrap: "anywhere",
        wordBreak: "keep-all",
        whiteSpace: "pre-wrap",
        textWrap: "balance",
        listStyleType: "none",
        listStylePosition: "inside",
      }),
      "overflow-wrap:anywhere",
      "word-break:keep-all",
      "white-space:pre-wrap",
      "text-wrap:balance",
      "list-style-type:none",
      "list-style-position:inside",
    );
  });

  it("compiles structured grid tracks and lets them win over equal columns", () => {
    const decls = c({
      display: "grid",
      gridColumns: 3,
      gridTemplateColumns: [{ fr: 1 }, 240, "20%", "auto", { min: 120, max: { fr: 2.5 } }],
    });
    const grid = decls.filter((d) => d.startsWith("grid-template-columns:"));
    expect(grid).toEqual(["grid-template-columns:1fr 240px 20% auto minmax(120px, 2.5fr)"]);
  });

  it("falls back to equal columns when only gridColumns is set", () => {
    const grid = c({ display: "grid", gridColumns: 3 }).filter((d) =>
      d.startsWith("grid-template-columns:"),
    );
    expect(grid).toHaveLength(1);
    expect(grid[0]).toContain("repeat(3");
  });

  it("compiles order and alignment", () => {
    has(
      c({ order: -2, alignContent: "space-between", justifyItems: "center", justifySelf: "end" }),
      "order:-2",
      "align-content:space-between",
      "justify-items:center",
      "justify-self:end",
    );
  });

  it("emits border shorthands before per-side and per-corner longhands", () => {
    const decls = c({
      borderWidth: 1,
      borderStyle: "solid",
      borderColor: { token: "color.border" },
      borderRadius: { token: "radius.md" },
      borderTopWidth: 4,
      borderBottomStyle: "dashed",
      borderLeftColor: { token: "color.accent" },
      borderTopLeftRadius: 0,
    });
    const idx = (prefix: string) => decls.findIndex((d) => d.startsWith(prefix));
    has(
      decls,
      "border-top-width:4px",
      "border-bottom-style:dashed",
      "border-left-color:var(--color-accent)",
      "border-top-left-radius:0px",
    );
    expect(idx("border-width:")).toBeLessThan(idx("border-top-width:"));
    expect(idx("border-style:")).toBeLessThan(idx("border-bottom-style:"));
    expect(idx("border-color:")).toBeLessThan(idx("border-left-color:"));
    expect(idx("border-radius:")).toBeLessThan(idx("border-top-left-radius:"));
  });

  it("compiles transforms in a fixed order and transition lists", () => {
    has(
      c({
        transform: { rotate: 15, scale: 1.05, translateY: -4, translateX: "1rem" },
        transition: [
          { property: "transform", duration: { token: "duration.fast" }, easing: "ease-out" },
          { property: "opacity", duration: 200, easing: "linear", delay: 50 },
        ],
      }),
      "transform:translateX(1rem) translateY(-4px) scale(1.05) rotate(15deg)",
      "transition:transform var(--duration-fast) ease-out, opacity 200ms linear 50ms",
    );
  });

  it("never lets hostile strings reach the stylesheet", () => {
    const hostile = ["red;}body{display:none", "url(javascript:alert(1))", "expression(alert(1))"];
    for (const value of hostile) {
      const decls = c({
        overflowWrap: value,
        listStyleType: value,
        gridTemplateColumns: [value],
        transform: { translateX: value },
        transition: [{ property: value, duration: 100, easing: "linear" }],
      } as unknown as StyleProps).join(";");
      expect(decls).not.toMatch(/javascript|expression|\}|url\(/);
    }
  });

  it("the page stylesheet disables transitions for reduced motion before node rules", () => {
    const doc = createDocument({
      name: "t",
      ids: sequentialIds(),
      now: "2026-01-01T00:00:00.000Z",
    });
    const css = compilePageCss(doc, doc.pageOrder[0] as string, { mode: "export" });
    const rm = css.indexOf("@media (prefers-reduced-motion:reduce)");
    expect(rm).toBeGreaterThan(-1);
    expect(css.slice(rm)).toContain("transition:none !important");
    expect(rm).toBeLessThan(css.indexOf(".r-"));
  });
});
