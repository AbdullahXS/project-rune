import { describe, expect, it } from "vitest";
import { labOf, PrintProof, PrintRange } from "../src/out/proof.ts";

const one = (proof: PrintProof, ...rgb: number[]) => {
  const p = new Uint8ClampedArray([...rgb, 255]);
  proof.run(p);
  return [...p.subarray(0, 3)];
};

describe("proof for print", () => {
  it("leaves greys and quiet colours alone", () => {
    const proof = new PrintProof("srgb", "coated", false, false);
    for (const v of [0, 40, 128, 200, 255]) {
      for (const c of one(proof, v, v, v)) expect(Math.abs(c - v)).toBeLessThan(4);
    }
    const skin = [196, 150, 125];
    one(proof, ...skin).forEach((v, i) => {
      expect(Math.abs(v - (skin[i] ?? 0))).toBeLessThan(4);
    });
  });
  it("dulls what inks cannot reach, more on uncoated paper, and marks it", () => {
    const coated = one(new PrintProof("srgb", "coated", false, false), 0, 0, 255);
    const uncoated = one(new PrintProof("srgb", "uncoated", false, false), 0, 0, 255);
    const strength = (c: number[]) => Math.max(...c) - Math.min(...c);
    expect(strength(coated)).toBeLessThan(215);
    expect(strength(uncoated)).toBeLessThan(strength(coated));
    const marked = new PrintProof("srgb", "coated", false, true);
    expect(one(marked, 0, 0, 255)).toEqual([128, 128, 128]);
    expect(one(marked, 196, 150, 125)).not.toEqual([128, 128, 128]);
  });
  it("shows the paper and its weaker black", () => {
    const proof = new PrintProof("srgb", "uncoated", true, false);
    const white = one(proof, 255, 255, 255);
    expect(white[0]).toBeLessThan(245);
    expect(one(proof, 0, 0, 0)[1]).toBeGreaterThan(45);
  });
  it("reaches the colours that were measured in print", () => {
    // Halftones from the same measurements (FOGRA51), which the model was not given.
    const range = new PrintRange("coated");
    const [X, Y, Z] = range.paper;
    const f = (t: number) => (t > 6 / 29 ? t ** 3 : ((t - 4 / 29) * 108) / 841);
    for (const [L, a, b] of [
      [75.43, 28.45, -9.24],
      [60.42, 52.69, -9.17],
      [79.15, -12.57, -24.94],
      [75.02, -16.2, -29.84],
      [57.69, 47.54, -13.21],
    ] as const) {
      const y = (L + 16) / 116;
      const lab = labOf(f(y + a / 500) / X, f(y) / Y, f(y - b / 200) / Z);
      expect(range.nearest(lab).away).toBeLessThan(3);
    }
  });
});
