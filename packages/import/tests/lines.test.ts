import { describe, expect, it } from "vitest";
import { assemble, type Letters } from "../src/lines.ts";

const letters = (text: string, x: number, y: number, more: Partial<Letters> = {}): Letters => ({
  text,
  x,
  y,
  angle: 0,
  width: text.length * 5,
  size: 10,
  family: "Deja Vu Sans",
  weight: 400,
  italic: false,
  color: "#000000",
  opacity: 1,
  spacing: 0,
  ...more,
});

describe("putting letters together", () => {
  it("does not take a font for a typewriter because of one sign", () => {
    const texts = assemble([
      letters("\u2212", 0, 10, { hint: { mono: true } }),
      letters("0.25", 5, 10, { hint: { mono: false } }),
      letters("\u2212", 0, 60, { hint: { mono: true } }),
    ]);
    expect(texts.map((t) => t.text)).toEqual(["\u22120.25", "\u2212"]);
    expect(texts.map((t) => t.hint?.mono)).toEqual([false, false]);
    const [code] = assemble([letters("let x", 0, 10, { hint: { mono: true } })]);
    expect(code?.hint?.mono).toBe(true);
  });

  it("does not count the gap behind a number to the width of the words", () => {
    const [item] = assemble([letters("1.", 0, 10), letters("Pears", 20, 10)]);
    expect(item?.text).toBe("1. Pears");
    expect(item?.widths?.[0]).toBeCloseTo(45 - 7.2, 1);
  });
});
