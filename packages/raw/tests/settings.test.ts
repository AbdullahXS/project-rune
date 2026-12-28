import { describe, expect, it } from "vitest";
import { copyGroups, isNeutral, NEUTRAL, type Settings, tidy } from "../src/settings.ts";

describe("settings", () => {
  it("are kept inside their limits, and what does nothing is dropped", () => {
    const wild = tidy({
      exposure: 99,
      contrast: Number.NaN,
      curve: [
        [1, 1],
        [0, 0],
      ],
      hues: {
        red: { hue: 0, saturation: 0, light: 0 },
        blue: { hue: 500, saturation: 0, light: 0 },
      },
      look: "other" as never,
    });
    expect(wild).toEqual({
      ...NEUTRAL,
      exposure: 5,
      hues: { blue: { hue: 100, saturation: 0, light: 0 } },
    });
    expect(isNeutral(tidy({}))).toBe(true);
    expect(isNeutral(wild)).toBe(false);
  });
  it("copy only the groups asked for, and what is automatic stays so", () => {
    const from: Settings = { ...NEUTRAL, exposure: 1, saturation: 20 };
    const onto: Settings = { ...NEUTRAL, kelvin: 3000, exposure: -1, contrast: 5 };
    expect(copyGroups(from, onto, ["light"])).toEqual({ ...NEUTRAL, exposure: 1, kelvin: 3000 });
    expect(copyGroups(from, onto, ["balance"])).toEqual({ ...NEUTRAL, exposure: -1, contrast: 5 });
  });
});
