import { createDocument, type RuneDocument, type VectorAsset } from "@rune/document";
import { describe, expect, it } from "vitest";
import { type LogoPart, logoParts, unitOf } from "../src/scene/solids/logo.ts";
import { area } from "../src/scene/solids/outline.ts";

const linear = (from: string, to: string, angle = 90) => ({
  type: "linear",
  angle,
  stops: [
    { color: from, at: 0 },
    { color: to, at: 100 },
  ],
});
const rect = (id: string, x: number, y: number, w: number, h: number, look: object) => ({
  [id]: { id, type: "rect", x, y, width: w, height: h, ...look },
});
const drawing = (nodes: object, rootIds = Object.keys(nodes)) =>
  ({
    id: "a_logo0000",
    kind: "vector",
    name: "Logo",
    origin: "drawn",
    viewBox: [0, 0, 200, 100],
    rootIds,
    nodes,
  }) as unknown as VectorAsset;
const doc: RuneDocument = createDocument({ name: "Logo" });
const partsOf = (asset: VectorAsset) => logoParts(doc, asset, true);

/** The colour at a place of the solid, as the texture gives it. */
function seen(asset: VectorAsset, part: LogoPart | undefined, x: number, y: number) {
  const { wash } = part ?? {};
  if (!wash) return null;
  const k = 1 / unitOf(asset);
  const at = ([a, b, c]: number[], size: number) =>
    Math.min(size - 1, Math.floor((a! * x * k + b! * y * k + c!) * size));
  const i = (at(wash.v, wash.height) * wash.width + at(wash.u, wash.width)) * 4;
  return [...wash.data.subarray(i, i + 3)];
}
const near = (got: number[] | null, want: number[], by = 3) =>
  want.forEach((n, i) => {
    expect(Math.abs((got?.[i] ?? -99) - n), `${got} for ${want}`).toBeLessThanOrEqual(by);
  });
const size = (part: LogoPart | undefined) => (part?.area ?? []).reduce((s, r) => s + area(r), 0);

describe("the colours of a drawing on a solid", () => {
  it("a gradient runs across its shape", () => {
    const asset = drawing(
      rect("v_a", 50, 0, 100, 100, { fillGradient: linear("#ff0000", "#0000ff") }),
    );
    const parts = partsOf(asset);
    expect(parts).toHaveLength(1);
    // The drawing's middle is 0,0; the shape spans -50 to 50.
    near(seen(asset, parts[0], -49.9, 0), [255, 0, 0]);
    near(seen(asset, parts[0], 0, 30), [128, 0, 128]);
    near(seen(asset, parts[0], 49.9, -30), [0, 0, 255]);
    // Its middle colour stands for it wherever a single one is needed.
    near(parts[0]?.color.slice(0, 3).map((n) => n * 255) ?? null, [128, 0, 128]);
  });

  it("0 degrees points up, and a turned shape turns its gradient", () => {
    const up = drawing(
      rect("v_a", 50, 0, 100, 100, { fillGradient: linear("#000000", "#ffffff", 0) }),
    );
    near(seen(up, partsOf(up)[0], 0, 49.9), [255, 255, 255]);
    near(seen(up, partsOf(up)[0], 0, -49.9), [0, 0, 0]);
    const turned = drawing(
      rect("v_a", 50, 0, 100, 100, {
        fillGradient: linear("#000000", "#ffffff", 0),
        // Turned around 0,0 and moved back to the middle.
        transform: { x: 150, y: -50, rotate: 90, scaleX: 1, scaleY: 1 },
      }),
    );
    const [part] = partsOf(turned);
    const ends = [seen(turned, part, -49, 0), seen(turned, part, 49, 0)].map((c) => c?.[0]);
    expect(Math.abs((ends[0] ?? 0) - (ends[1] ?? 0))).toBeGreaterThan(240);
  });

  it("a radial gradient is round, to the far corners", () => {
    const asset = drawing(
      rect("v_a", 0, 0, 200, 100, {
        fillGradient: { ...linear("#ffffff", "#000000"), type: "radial" },
      }),
    );
    const [part] = partsOf(asset);
    near(seen(asset, part, 0, 0), [255, 255, 255], 4);
    near(seen(asset, part, 40, 0), seen(asset, part, 0, 40) as number[], 4);
    near(seen(asset, part, 99.8, 49.8), [0, 0, 0], 4);
  });

  it("a shade that fades out is mixed into what lies below", () => {
    const asset = drawing({
      ...rect("v_a", 0, 0, 100, 100, { fill: "#00ff00" }),
      ...rect("v_b", 50, 0, 100, 100, { fillGradient: linear("#000000", "#00000000") }),
    });
    const parts = partsOf(asset);
    // Green alone, green under the shade, and the shade alone.
    expect(parts.map(size).map(Math.round).sort()).toEqual([5000, 5000, 5000]);
    const both = parts.find((p) => p.wash && p.wash.opacity > 0.99 && p.area.flat()[0]![0] < 0.1);
    near(seen(asset, both, -49.8, 0), [0, 1, 0], 4);
    near(seen(asset, both, -0.2, 0), [0, 127, 0], 4);
    expect(parts.filter((p) => !p.wash).map((p) => p.color)).toEqual([[0, 1, 0, 1]]);
  });

  it("an opaque gradient covers what is below and stays in one piece", () => {
    const asset = drawing({
      ...rect("v_a", 0, 0, 100, 100, { fill: "#00ff00" }),
      ...rect("v_b", 50, 0, 100, 100, { fillGradient: linear("#ff0000", "#0000ff") }),
    });
    expect(partsOf(asset).map(size).map(Math.round)).toEqual([10000, 5000]);
  });

  it("copies turned around a centre each keep the gradient along themselves", () => {
    const asset = drawing(
      {
        ...rect("v_a", 90, 5, 20, 30, { fillGradient: linear("#ffffff", "#000000", 180) }),
        v_g: {
          id: "v_g",
          type: "group",
          children: ["v_a"],
          repeat: { kind: "radial", count: 2, radius: 40, sweep: 360, turn: true },
        },
      },
      ["v_g"],
    );
    const parts = partsOf(asset);
    expect(parts).toHaveLength(2);
    // White at one end of each, and those ends lie on opposite sides.
    const bright = parts.map((p) => {
      const ys = p.area.flat().map((q) => q[1]);
      const x = p.area.flat().reduce((s, q) => s + q[0], 0) / p.area.flat().length;
      const [low, high] = [Math.min(...ys), Math.max(...ys)];
      return (seen(asset, p, x, high - 0.2)?.[0] ?? 0) > (seen(asset, p, x, low + 0.2)?.[0] ?? 0);
    });
    expect([...bright].sort()).toEqual([false, true]);
  });

  it("one colour in several shapes is one body, as before", () => {
    const asset = drawing({
      ...rect("v_a", 0, 0, 50, 100, { fill: "#112233" }),
      ...rect("v_b", 150, 0, 50, 100, { fill: "#112233" }),
    });
    const parts = partsOf(asset);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.wash).toBeUndefined();
  });
});
