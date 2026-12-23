import type { VectorAsset, VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import { importSvg, listPaints, replacePaint, vectorToSvg } from "../src/index.ts";

const imported = (source: string): { asset: VectorAsset; warnings: string[] } => {
  const result = importSvg(source);
  if (!result.ok) throw new Error(result.reason);
  return result;
};
const only = (asset: VectorAsset): VectorNode => Object.values(asset.nodes)[0]!;

const svg = (defs: string, shape: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><defs>${defs}</defs>${shape}</svg>`;
const stops = '<stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/>';
const rect = '<rect width="200" height="100" fill="url(#g)"/>';

describe("gradients", () => {
  it("imports a horizontal linear gradient as a 90 degree CSS gradient", () => {
    const { asset, warnings } = imported(
      svg(`<linearGradient id="g">${stops}</linearGradient>`, rect),
    );
    expect(warnings).toEqual([]);
    expect(only(asset).fill).toBe("#FF0000");
    expect(only(asset).fillGradient).toEqual({
      type: "linear",
      angle: 90,
      stops: [
        { color: "#FF0000", at: 0 },
        { color: "#0000FF", at: 100 },
      ],
    });
  });

  it("places user-space stops inside the shape, padding the ends", () => {
    const { asset } = imported(
      svg(
        `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="50" y1="0" x2="150" y2="0">${stops}</linearGradient>`,
        rect,
      ),
    );
    expect(only(asset).fillGradient?.stops.map((s) => s.at)).toEqual([25, 75]);
  });

  it("keeps radial gradients and inherited stops", () => {
    const { asset } = imported(
      svg(
        `<linearGradient id="base">${stops}</linearGradient><radialGradient id="g" href="#base" gradientUnits="userSpaceOnUse" cx="100" cy="50" r="50"/>`,
        rect,
      ),
    );
    const gradient = only(asset).fillGradient;
    expect(gradient?.type).toBe("radial");
    expect(gradient?.stops.at(-1)?.at).toBeCloseTo(44.72, 1);
  });

  it("gives every copy its own ids and puts token colours in stops", () => {
    const { asset } = imported(svg(`<linearGradient id="g">${stops}</linearGradient>`, rect));
    const node = only(asset);
    node.fillGradient!.stops[0]!.color = { token: "color.accent" };
    const a = vectorToSvg(asset, { idPrefix: "one-" });
    const b = vectorToSvg(asset, { idPrefix: "two-" });
    expect(a).toContain('id="rg-one-0"');
    expect(a).toContain('fill="url(#rg-one-0)"');
    expect(b).toContain("rg-two-0");
    expect(a).toContain("stop-color:var(--color-accent)");
  });

  it("lists and recolours stop paints", () => {
    const { asset } = imported(svg(`<linearGradient id="g">${stops}</linearGradient>`, rect));
    const use = listPaints(asset).find((u) => u.paint === "#0000FF");
    expect(use?.stops).toHaveLength(1);
    const next = replacePaint(asset, "#0000FF", { token: "color.accent" });
    expect(only(next).fillGradient?.stops[1]?.color).toEqual({ token: "color.accent" });
  });
});
