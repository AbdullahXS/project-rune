import type { StyleProps } from "@rune/document";
import { describe, expect, it } from "vitest";
import { compileStyleProps } from "../src/index.ts";

const c = (p: StyleProps, assetUrl?: (id: string) => string | undefined) =>
  compileStyleProps(p, { assetUrl });

describe("compileStyleProps", () => {
  it("maps layout props to kebab-case", () => {
    expect(
      c({ display: "flex", flexDirection: "column", justifyContent: "space-between", flexGrow: 1 }),
    ).toEqual([
      "display:flex",
      "flex-direction:column",
      "justify-content:space-between",
      "flex-grow:1",
    ]);
  });
  it("handles space tokens vs literals and lengths", () => {
    expect(
      c({
        paddingTop: { token: "space.lg" },
        paddingLeft: 12,
        marginTop: "auto",
        width: "50%",
        gap: { token: "space.sm" },
      }),
    ).toEqual([
      "gap:var(--space-sm)",
      "width:50%",
      "padding-top:var(--space-lg)",
      "padding-left:12px",
      "margin-top:auto",
    ]);
  });
  it("rejects a token from the wrong group", () => {
    expect(c({ gap: { token: "color.accent" } } as unknown as StyleProps)).toEqual([]);
  });
  it("grid", () => {
    expect(c({ gridColumns: 3, gridColumnSpan: 2 })).toEqual([
      "grid-template-columns:repeat(3, minmax(0, 1fr))",
      "grid-column:span 2",
    ]);
  });
  it("expands textStyle and lets explicit props override after", () => {
    const out = c({ fontSize: 20, textStyle: { token: "text.h1" }, letterSpacing: 0.1 });
    expect(out.slice(0, 6)).toEqual([
      "font-family:var(--text-h1-font)",
      "font-size:var(--text-h1-size)",
      "line-height:var(--text-h1-line)",
      "font-weight:var(--text-h1-weight)",
      "letter-spacing:var(--text-h1-tracking)",
      "text-transform:var(--text-h1-transform)",
    ]);
    expect(out.slice(6)).toEqual(["font-size:20px", "letter-spacing:0.1em"]);
  });
  it("fontFamily token", () => {
    expect(c({ fontFamily: { token: "font.mono" } })).toEqual(["font-family:var(--font-mono)"]);
  });
  it("box shadow", () => {
    expect(c({ boxShadow: { token: "shadow.md" } })).toEqual(["box-shadow:var(--shadow-md)"]);
    expect(c({ boxShadow: "none" })).toEqual(["box-shadow:none"]);
    const near = { x: 0, y: 1, blur: 2, spread: 0, color: "#00000033" };
    expect(c({ boxShadow: [near, { ...near, y: -4, inset: true }] })).toEqual([
      "box-shadow:0px 1px 2px 0px #00000033,inset 0px -4px 2px 0px #00000033",
    ]);
    const hostile = { ...near, color: "red;}body{display:none" };
    expect(c({ boxShadow: [hostile, near] })).toEqual(["box-shadow:0px 1px 2px 0px #00000033"]);
    expect(c({ boxShadow: [hostile] })).toEqual([]);
  });
  it("colors and plain numbers", () => {
    expect(
      c({ backgroundColor: { token: "color.bg" }, color: "#fff", opacity: 0.5, zIndex: 3 }),
    ).toEqual(["z-index:3", "background-color:var(--color-bg)", "color:#fff", "opacity:0.5"]);
  });
  it("gradients", () => {
    expect(
      c({
        backgroundGradient: {
          type: "linear",
          angle: 90,
          stops: [
            { color: "#000000", at: 0 },
            { color: { token: "color.accent" }, at: 100 },
          ],
        },
      })[0],
    ).toBe("background-image:linear-gradient(90deg, #000000 0%, var(--color-accent) 100%)");
    expect(
      c({
        backgroundGradient: {
          type: "radial",
          stops: [
            { color: "#000000", at: 0 },
            { color: "#ffffff", at: 100 },
          ],
        },
      })[0],
    ).toBe("background-image:radial-gradient(circle, #000000 0%, #ffffff 100%)");
  });
  it("layers gradient over asset", () => {
    const out = c(
      {
        backgroundGradient: {
          type: "linear",
          stops: [
            { color: "#00000080", at: 0 },
            { color: "#00000000", at: 100 },
          ],
        },
        backgroundAsset: { assetId: "a_abcdef" },
      },
      () => "https://x.test/a.png",
    );
    expect(out[0]).toBe(
      'background-image:linear-gradient(180deg, #00000080 0%, #00000000 100%), url("https://x.test/a.png")',
    );
    expect(out).toContain("background-size:auto, cover");
  });
  it("background asset: escapes and rejects", () => {
    const one = (url: string | undefined) =>
      c({ backgroundAsset: { assetId: "a_abcdef", repeat: true } }, () => url);
    expect(one("https://x.test/a.png")).toEqual([
      'background-image:url("https://x.test/a.png")',
      "background-size:cover",
      "background-position:center",
      "background-repeat:repeat",
    ]);
    expect(one('https://x.test/a"b\\c.png')[0]).toBe(
      'background-image:url("https://x.test/a\\"b\\\\c.png")',
    );
    expect(one("/assets/a.png")[0]).toContain('url("/assets/a.png")');
    expect(one("data:image/png;base64,AAAA")).toHaveLength(4);
    for (const bad of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,x",
      "http://x.test/a.png",
      "//evil.test/a.png",
      "https://x.test/a\n.png",
      undefined,
    ]) {
      expect(one(bad)).toEqual([]);
    }
    expect(c({ backgroundAsset: { assetId: "a_abcdef" } })).toEqual([]);
  });
  it("ignores unknown keys", () => {
    expect(c({ display: "block", evil: "x; background:red" } as unknown as StyleProps)).toEqual([
      "display:block",
    ]);
  });
});
