import { describe, expect, it } from "vitest";
import { bidiLevels, bidiRuns, firstStrong, hasRtl, visualIndices } from "../src/bidi.ts";

/** The line as it is seen, left to right. */
function shown(text: string, base: "ltr" | "rtl"): string {
  const runs = bidiRuns(text, bidiLevels(text, base), base);
  return visualIndices(runs.map((r) => r.level))
    .map((i) => {
      const run = runs[i]!;
      const part = text.slice(run.start, run.end);
      return run.level % 2 ? [...part].reverse().join("") : part;
    })
    .join("");
}

describe("writing direction", () => {
  it("goes by the first letter that has a direction", () => {
    expect(firstStrong("שלום world")).toBe("rtl");
    expect(firstStrong("Rune של")).toBe("ltr");
    expect(firstStrong("2024: مرحبا")).toBe("rtl");
    expect(firstStrong("١٢٣ 45 !")).toBeNull();
    expect(hasRtl("plain (text) 12")).toBe(false);
    expect(hasRtl("an اردو word")).toBe(true);
  });

  it("orders Hebrew with numbers and Latin words", () => {
    expect(shown("שלום 123 עולם", "rtl")).toBe("םלוע 123 םולש");
    expect(shown("abc אבג 12 דהו xyz", "ltr")).toBe("abc והד 12 גבא xyz");
    // Brackets keep their logical character here; the font mirrors them when it draws.
    expect(shown("אב (CD)", "rtl")).toBe(")CD( בא");
  });

  it("turns nested levels round once each", () => {
    expect(visualIndices([0, 0, 0])).toEqual([0, 1, 2]);
    expect(visualIndices([1, 2, 1])).toEqual([2, 1, 0]);
    expect(visualIndices([0, 1, 1, 0])).toEqual([0, 2, 1, 3]);
    expect(visualIndices([1, 2, 2, 1])).toEqual([3, 1, 2, 0]);
  });
});
