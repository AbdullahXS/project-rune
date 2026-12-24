import { GradientSchema } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  cube,
  GRADIENTS,
  generator,
  gradePixels,
  grader,
  LIGHTS,
  LOOKS,
  paintNow,
  radiance,
  SOUNDS,
  STOCK_TEXTURES,
  settingsOf,
  wav,
} from "../src/index.ts";

const SAMPLES: [number, number, number][] = [
  [0, 0, 0],
  [1, 1, 1],
  [0.2, 0.7, 0.4],
];
const unique = (list: readonly { id: string }[]) =>
  new Set(list.map((e) => e.id)).size === list.length;

describe("built-in stock", () => {
  it("has at least 200 different, valid gradients", () => {
    expect(GRADIENTS.length).toBeGreaterThanOrEqual(200);
    expect(unique(GRADIENTS)).toBe(true);
    expect(new Set(GRADIENTS.map((g) => JSON.stringify(g.gradient))).size).toBe(GRADIENTS.length);
    for (const g of GRADIENTS) expect(GradientSchema.safeParse(g.gradient).success).toBe(true);
  });

  it("has at least 100 textures whose settings are all accepted as written", () => {
    expect(STOCK_TEXTURES.length).toBeGreaterThanOrEqual(100);
    expect(unique(STOCK_TEXTURES)).toBe(true);
    for (const t of STOCK_TEXTURES) {
      const gen = generator(t.generator);
      expect(gen?.kind).toBe("raster");
      if (gen?.kind !== "raster") continue;
      expect(settingsOf(gen, t.settings), t.id).toMatchObject(t.settings);
      for (const c of t.colors) expect(c).toMatch(/^#[0-9A-F]{6}$/);
      paintNow(gen, t, 8, 8);
    }
  });

  // Renders every sound, which takes a while on a busy computer.
  it("has at least 60 sounds that are audible, bounded and the same every time", {
    timeout: 60_000,
  }, () => {
    expect(SOUNDS.length).toBeGreaterThanOrEqual(60);
    expect(unique(SOUNDS)).toBe(true);
    for (const s of SOUNDS) {
      const [left, right] = s.render();
      expect(left.length).toBe(Math.round(s.seconds * 44100));
      let peak = 0;
      for (let i = 0; i < left.length; i++)
        peak = Math.max(peak, Math.abs(left[i] as number), Math.abs(right[i] as number));
      expect(peak, s.id).toBeGreaterThan(0.2);
      expect(peak, s.id).toBeLessThanOrEqual(0.86);
    }
    const first = SOUNDS[0]?.render();
    expect(SOUNDS[0]?.render()).toEqual(first);
    const file = wav(first as [Float32Array, Float32Array]);
    expect(new TextDecoder().decode(file.slice(0, 4))).toBe("RIFF");
    expect(file.length).toBe(44 + (first as [Float32Array, Float32Array])[0].length * 4);
  });

  it("has at least 40 looks that stay in range and write a cube", () => {
    expect(LOOKS.length).toBeGreaterThanOrEqual(40);
    expect(unique(LOOKS)).toBe(true);
    for (const look of LOOKS) {
      const apply = grader(look.grade);
      for (const c of SAMPLES) {
        for (const v of apply(...c)) expect(v >= 0 && v <= 1, look.id).toBe(true);
      }
    }
    const [first] = LOOKS;
    const lines = cube(first!, 3).trim().split("\n");
    expect(lines.slice(0, 2)).toEqual([`TITLE "${first?.name}"`, "LUT_3D_SIZE 3"]);
    expect(lines).toHaveLength(2 + 27);
    const pixels = new Uint8ClampedArray([10, 120, 240, 200]);
    gradePixels(pixels, first!.grade, 0);
    expect([...pixels]).toEqual([10, 120, 240, 200]);
  });

  it("writes light as a Radiance picture", () => {
    expect(LIGHTS.length).toBeGreaterThanOrEqual(12);
    const bytes = radiance(LIGHTS[0]!, 64);
    const head = new TextDecoder().decode(bytes.slice(0, 60));
    expect(head).toContain("#?RADIANCE");
    expect(head).toContain("-Y 32 +X 64");
  });
});
