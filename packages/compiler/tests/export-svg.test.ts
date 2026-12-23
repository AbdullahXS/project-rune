import { parseXml } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { exportPageSvg } from "../src/index.ts";
import { apply, assets, richDocument } from "./fixture.ts";

const base = richDocument();
const home = base.pageOrder[0] as string;
const doc = apply(base, [
  { type: "page.update", params: { pageId: home, artboard: { width: 800, height: 600 } } },
  {
    type: "node.updateStyle",
    params: {
      nodeId: "n_card00000001",
      target: "base",
      set: {
        backgroundGradient: {
          type: "radial",
          stops: [
            { color: "#FF0000", at: 0 },
            { color: { token: "color.accent" }, at: 100 },
          ],
        },
        borderRadius: 12,
        boxShadow: { token: "shadow.md" },
        opacity: 0.9,
        filter: { blur: 2, brightness: 1.2 },
        overflow: "hidden",
      },
    },
  },
  {
    type: "node.updateStyle",
    params: { nodeId: "n_image0000001", target: "base", set: { borderRadius: 20 } },
  },
]);

const box = (x: number, y: number, width = 200, height = 100) => ({ x, y, width, height });
const options = {
  assets,
  boxes: {
    n_section00001: box(0, 0, 800, 600),
    n_image0000001: box(10, 10),
    n_instance0001: box(20, 200),
    n_instance0002: box(300, 200),
    "n_instance0002/n_cardtitle001": box(310, 210, 180, 30),
  },
  lines: {
    "n_instance0002/n_cardtitle001": [
      { x: 311, y: 212, text: "Sec" },
      { x: 311, y: 240, text: "ond" },
    ],
  },
};

describe("exportPageSvg", () => {
  const result = exportPageSvg(doc, home, options);
  const svg = result.ok ? result.svg : "";

  it("expands instances with overrides and uses measured lines", () => {
    expect(svg).toContain(">Sec</tspan>");
    expect(svg).toMatch(/<tspan x="311" y="[\d.]+">ond<\/tspan>/);
    expect(svg).not.toContain(">Second<");
  });

  it("draws gradients, clips, shadows and filters", () => {
    for (const part of [
      "<radialGradient",
      "<clipPath",
      "<feGaussianBlur",
      "<feFuncR",
      'opacity="0.9"',
    ]) {
      expect(svg).toContain(part);
    }
    expect(svg).toMatch(/<image [^>]*clip-path="url\(#d\d+\)"/);
    expect(() => parseXml(svg)).not.toThrow();
    // Every reference points at a definition.
    const ids = new Set([...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref);
  });

  it("reports what it cannot draw", () => {
    const other = apply(doc, [
      {
        type: "node.updateStyle",
        params: {
          nodeId: "n_card00000001",
          target: "base",
          set: { backdropBlur: 4, mixBlendMode: "multiply" },
        },
      },
    ]);
    const out = exportPageSvg(other, home, options);
    expect(out.ok && out.warnings).toEqual(
      expect.arrayContaining(["Backdrop blur is not exported", "Blend modes are not exported"]),
    );
  });
});
