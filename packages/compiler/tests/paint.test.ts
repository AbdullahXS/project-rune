import type { StyleProps } from "@rune/document";
import { parseXml } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { compileNodeCss, compileStyleProps, exportPageSvg } from "../src/index.ts";
import { apply, assets, richDocument } from "./fixture.ts";

const css = (props: StyleProps) => compileStyleProps(props).join(";");
const stops = [
  { color: "#ff0000", at: 0 },
  { color: { token: "color.accent" }, at: 100 },
];

describe("fills, strokes and effects as CSS", () => {
  it("stacks paints, leaves hidden ones out and keeps token colours linked", () => {
    const out = css({
      backgroundColor: "#ffffff",
      backgroundLayers: [
        { type: "solid", color: { token: "color.accent" }, opacity: 0.5, blend: "multiply" },
        { type: "solid", color: "#00ff00", hidden: true },
        { type: "gradient", gradient: { type: "conic", angle: 90, x: 20, y: 30, stops } },
        { type: "pattern", pattern: "dots", color: "#112233", size: 20, weight: 2, opacity: 0.5 },
      ],
    });
    expect(out).toContain("color-mix(in srgb, var(--color-accent) 50%, transparent)");
    expect(out).toContain("conic-gradient(from 90deg at 20% 30%, #ff0000 0%");
    expect(out).toContain("radial-gradient(circle, #11223380 2px, transparent 2.5px)");
    expect(out).toContain("background-blend-mode:multiply, normal, normal");
    expect(out).not.toContain("#00ff00");
  });

  it("lets a smaller screen size drop the paints, shadows and mask of a larger one", () => {
    expect(css({ backgroundLayers: [] })).toBe("background-image:none");
    expect(css({ clipShape: { type: "none" } })).toBe("clip-path:none");
    const shadow = { x: 0, y: 1, blur: 2, spread: 0, color: "#000000" };
    expect(css({ boxShadow: [{ ...shadow, hidden: true }] })).toBe("box-shadow:none");
    expect(css({ hiddenEffects: { backdropBlur: 9 } })).toBe("");
  });

  it("never lets an unchecked value through", () => {
    const hostile = {
      backgroundLayers: [
        { type: "solid", color: "red;}body{display:none" },
        { type: "pattern", pattern: "dots", color: "#000000", size: "1px)", weight: 1 },
        { type: "url", value: "javascript:1" },
      ],
      outlineStyle: "solid;x:y",
    } as unknown as StyleProps;
    expect(css(hostile)).toBe("background-image:none");
  });

  it("gives the focus ring back to an element with an outside stroke", () => {
    const doc = apply(richDocument(), [
      {
        type: "node.updateStyle",
        params: {
          nodeId: "n_card00000001",
          target: "base",
          set: { outlineWidth: 2, outlineStyle: "solid", outlineOffset: -1 },
        },
      },
    ]);
    const node = doc.nodes.n_card00000001;
    if (!node) throw new Error("fixture");
    const out = compileNodeCss(node, { breakpoints: { tablet: 834, mobile: 390 } });
    expect(out).toContain("outline-width:2px;outline-style:solid;outline-offset:-1px");
    expect(out).toContain(":focus-visible{outline:revert");
  });
});

describe("fills, strokes and effects as SVG", () => {
  const base = richDocument();
  const home = base.pageOrder[0] as string;
  const draw = (set: StyleProps) => {
    const doc = apply(base, [
      { type: "page.update", params: { pageId: home, artboard: { width: 800, height: 600 } } },
      { type: "node.updateStyle", params: { nodeId: "n_card00000001", target: "base", set } },
    ]);
    const out = exportPageSvg(doc, home, {
      assets,
      boxes: {
        n_section00001: { x: 0, y: 0, width: 800, height: 600 },
        n_instance0001: { x: 0, y: 0, width: 200, height: 100 },
      },
    });
    if (!out.ok) throw new Error(out.reason);
    expect(() => parseXml(out.svg)).not.toThrow();
    const ids = new Set([...out.svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const [, ref] of out.svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref);
    return out;
  };

  it("draws every kind of paint, lowest first, blending only within the element", () => {
    const { svg } = draw({
      backgroundLayers: [
        { type: "solid", color: "#123456", opacity: 0.5, blend: "multiply" },
        { type: "pattern", pattern: "grid", color: "#654321", size: 20, weight: 1 },
        { type: "pattern", pattern: "lines", color: "#abcdef", size: 20, weight: 1 },
        { type: "gradient", gradient: { type: "conic", stops } },
      ],
    });
    expect(svg.match(/<path d="M100 50L/g)).toHaveLength(360);
    expect(svg).toContain('spreadMethod="repeat"');
    expect(svg).toContain("isolation:isolate");
    expect(svg).toContain('fill-opacity="0.5" style="mix-blend-mode:multiply"');
    expect(svg.indexOf("crispEdges")).toBeLessThan(svg.indexOf('fill="#123456"'));
  });

  it("mixes a fade like the browser: the clear end takes no colour of its own", () => {
    const { svg } = draw({
      backgroundGradient: {
        type: "linear",
        stops: [
          { color: "#ff0000", at: 0 },
          { color: "transparent", at: 100 },
        ],
      },
    });
    const colours = [...svg.matchAll(/stop-color="(#\w+)" stop-opacity="([\d.]+)"/g)];
    expect(colours.length).toBeGreaterThan(5);
    for (const [, colour, alpha] of colours) if (Number(alpha) > 0) expect(colour).toBe("#FF0000");
  });

  it("draws each corner, dashes, outside strokes and inner shadows", () => {
    expect(draw({ backgroundColor: "#ff0000", borderTopLeftRadius: 20 }).svg).toMatch(
      /<path d="M20 0L200 0/,
    );
    expect(draw({ backgroundColor: "#ff0000", borderRadius: "50%" }).svg).toContain(
      'rx="100" ry="50"',
    );
    // Four sides, in both places the component is used.
    const dashed = draw({ borderWidth: 4, borderStyle: "dashed", borderColor: "#00ff00" }).svg;
    expect(dashed.match(/stroke-dasharray="8 [\d.]+"/g)).toHaveLength(8);
    const outside = draw({ outlineWidth: 4, outlineStyle: "solid", outlineColor: "#0000ff" }).svg;
    expect(outside).toContain('x="-2" y="-2" width="204" height="104" fill="none"');
    const inner = draw({
      boxShadow: [{ x: 0, y: 2, blur: 4, spread: 0, color: "#00000080", inset: true }],
    });
    expect(inner.svg).toContain('fill-rule="evenodd"');
    expect(inner.warnings.join()).not.toMatch(/shadow/i);
  });
});
