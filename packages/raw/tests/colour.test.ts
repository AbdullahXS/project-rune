import { describe, expect, it } from "vitest";
import { colourOf } from "../src/cameras.ts";
import { CameraColour, lightOf, settingOf, workTo } from "../src/develop/colour.ts";

describe("colour of light", () => {
  it("finds the setting that made a light", () => {
    for (const kelvin of [2300, 2850, 4000, 5500, 6500, 9000, 15000]) {
      for (const tint of [-40, 0, 25]) {
        const s = settingOf(lightOf(kelvin, tint));
        expect(Math.abs(s.kelvin / kelvin - 1)).toBeLessThan(0.004);
        expect(s.tint).toBeCloseTo(tint, 0);
      }
    }
  });
  it("knows daylight: D65 is 6500 K and a little green", () => {
    const s = settingOf([0.9505, 1, 1.0888]);
    expect(s.kelvin).toBeGreaterThan(6400);
    expect(s.kelvin).toBeLessThan(6600);
    expect(s.tint).toBeGreaterThan(5);
    expect(s.tint).toBeLessThan(15);
  });
  it("turns a camera's own balance into a light and back", () => {
    const camera = new CameraColour(colourOf("NIKON CORPORATION", "NIKON D610", null));
    for (const b of [
      [1.86, 1, 1.43],
      [1.3, 1, 2.4],
    ] as [number, number, number][]) {
      const s = camera.settingFor(b);
      const back = camera.balanceFor(s.kelvin, s.tint);
      expect(back[0]).toBeCloseTo(b[0], 1);
      expect(back[2]).toBeCloseTo(b[2], 1);
    }
  });
  it("keeps grey grey in every space", () => {
    const camera = new CameraColour(colourOf("Canon", "Canon EOS 6D", null));
    const m = camera.toWork(5200, 10);
    const out = workTo("srgb");
    for (let r = 0; r < 3; r++) {
      expect(m[r * 3]! + m[r * 3 + 1]! + m[r * 3 + 2]!).toBeCloseTo(1, 6);
      expect(out[r * 3]! + out[r * 3 + 1]! + out[r * 3 + 2]!).toBeCloseTo(1, 3);
    }
  });
});
