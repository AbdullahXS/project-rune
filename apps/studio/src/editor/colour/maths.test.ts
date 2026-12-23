import { describe, expect, it } from "vitest";
import {
  type Against,
  contrastOf,
  fromHsv,
  fromOklch,
  harmoniesOf,
  hexOf,
  levelOf,
  nearestPassing,
  parseAny,
  type Rgba,
  shadesOf,
  toHsl,
  toHsv,
  toOklch,
  unreadable,
} from "./maths.ts";

const c = (text: string) => parseAny(text) as Rgba;
const SAMPLES = ["#3d5afe", "#c2410c", "#000000", "#ffffff", "#7f7f7f", "#00ff7f", "#fefe01"];

describe("colour maths", () => {
  it("goes through every colour space and back without changing a colour", () => {
    for (const hex of SAMPLES) {
      expect(hexOf(fromHsv(toHsv(c(hex))))).toBe(hex);
      expect(hexOf(fromOklch(toOklch(c(hex))))).toBe(hex);
      const { h, s, l } = toHsl(c(hex));
      expect(hexOf(c(`hsl(${h} ${s * 100}% ${l * 100}%)`))).toBe(hex);
    }
  });

  it("reads what people paste", () => {
    expect(hexOf(c("C2410C"))).toBe("#c2410c");
    expect(hexOf(c("rgb(194 65 12 / 50%)"))).toBe("#c2410c80");
    expect(hexOf(c("Tomato"))).toBe("#ff6347");
    expect(hexOf(c("oklch(62.8% 0.2577 29.23)"))).toBe("#ff0000");
    for (const bad of ["", "#12", "url(x)", "red;}", "oklch(50 1 1)"])
      expect(parseAny(bad)).toBeNull();
  });

  it("measures text against the worst colour behind it", () => {
    const against: Against = { role: "text", behind: [c("#fff"), c("#777")], need: 4.5 };
    expect(contrastOf(c("#000"), against)).toBeCloseTo(4.69, 1);
    expect(contrastOf(c("#fff"), { ...against, behind: [c("#fff")] })).toBe(1);
    // A see-through surface is judged with what shines through.
    const ground: Against = { role: "ground", behind: [c("#fff")], text: c("#fff"), need: 4.5 };
    expect(contrastOf(c("#00000000"), ground)).toBe(1);
    expect(levelOf(4.6, 4.5)).toBe("AA");
    expect(levelOf(4.6, 3)).toBe("AAA");
    expect(levelOf(2.9, 3)).toBeNull();
  });

  it("finds the closest readable colour of the same hue, or none", () => {
    const against: Against = { role: "text", behind: [c("#ffffff")], need: 4.5 };
    for (const hex of ["#ff9900", "#3dd5fe", "#88cc88"]) {
      const made = nearestPassing(c(hex), against) as Rgba;
      const ratio = contrastOf(made, against);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
      expect(ratio).toBeLessThan(4.75);
      expect(Math.abs(toOklch(made).h - toOklch(c(hex)).h)).toBeLessThan(4);
    }
    expect(nearestPassing(c("#111111"), against)).toEqual(c("#111111"));
    const nowhere: Against = { ...against, behind: [c("#fff"), c("#000"), c("#777")] };
    expect(nearestPassing(c("#f00"), nowhere)).toBeNull();
  });

  it("makes shades from light to dark that keep the colour itself", () => {
    const shades = shadesOf(c("#3d5afe"));
    const light = shades.map((s) => toOklch(c(s.hex)).l);
    expect([...light].sort((a, b) => b - a)).toEqual(light);
    expect(shades.filter((s) => s.own).map((s) => s.hex)).toEqual(["#3d5afe"]);
  });

  it("makes harmonies that include the colour", () => {
    for (const h of harmoniesOf(c("#c2410c"))) expect(h.colours).toContain("#c2410c");
  });

  it("marks where the field is unreadable", () => {
    const marks = unreadable(0, 1, { role: "text", behind: [c("#fff")], need: 4.5 });
    expect(marks.some(([, v]) => v > 0.95)).toBe(true);
    expect(marks.some(([, v]) => v < 0.3)).toBe(false);
  });
});
