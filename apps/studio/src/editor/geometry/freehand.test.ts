import { describe, expect, it } from "vitest";
import { curveAt, fitCurves } from "./freehand.ts";

const wave = Array.from({ length: 200 }, (_, i) => ({ x: i * 2, y: Math.sin(i / 20) * 60 }));

describe("pencil smoothing", () => {
  it("keeps the ends and stays near the hand", () => {
    const curves = fitCurves(wave, 1);
    expect(curves[0]![0]).toEqual(wave[0]);
    expect(curves.at(-1)![3]).toEqual(wave.at(-1));
    const line = curves.flatMap((c) => Array.from({ length: 21 }, (_, i) => curveAt(c, i / 20)));
    for (const p of wave) {
      expect(Math.min(...line.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))).toBeLessThan(6);
    }
  });
  it("needs far fewer points, and fewer still when smoother", () => {
    const exact = fitCurves(wave, 0.5).length;
    const smooth = fitCurves(wave, 200).length;
    expect(exact).toBeLessThan(30);
    expect(smooth).toBeLessThan(exact);
  });
  it("copes with a dot and a repeated point", () => {
    expect(fitCurves([{ x: 1, y: 1 }], 1)).toEqual([]);
    expect(() => fitCurves([wave[0]!, wave[0]!, wave[5]!], 1)).not.toThrow();
  });
});
