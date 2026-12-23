import { describe, expect, it } from "vitest";
import { withMotion } from "./motion-model.ts";

describe("motion presets", () => {
  it("adds, adjusts and removes one effect without touching the others", () => {
    const one = withMotion(undefined, "entrance", { preset: "rise" });
    expect(one).toEqual({ entrance: { preset: "rise" } });
    const two = withMotion(one!, "scroll", { preset: "parallax" });
    expect(two?.scroll).toEqual({ preset: "parallax", intensity: 0.5 });
    const delayed = withMotion(two!, "entrance", { delay: 200 });
    expect(delayed?.entrance).toEqual({ preset: "rise", delay: 200 });
    expect(withMotion(delayed!, "entrance", { delay: undefined })?.entrance).toEqual({
      preset: "rise",
    });
    expect(withMotion(delayed!, "entrance", { preset: null })).toEqual({ scroll: two?.scroll });
    expect(withMotion(one!, "entrance", { preset: null })).toBeNull();
  });

  it("does not create an effect that has no preset", () => {
    expect(withMotion(undefined, "hover", { duration: 100 })).toBeNull();
  });
});
