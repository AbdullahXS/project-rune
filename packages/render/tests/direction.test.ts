import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { facesFor, letter } from "../src/scene/solids/letters.ts";
import { clusters, layoutText, type TextContent } from "../src/text.ts";
import { layoutAtoms } from "../src/units.ts";

/**
 * Every code point is half the font size wide. A font with an "fi" ligature draws it as one shape,
 * unless the letters are spaced, as browsers do.
 */
function context(): CanvasRenderingContext2D {
  const ctx = {
    font: "100px x",
    letterSpacing: "0px",
    direction: "ltr",
    measureText(text: string) {
      const size = Number(/([\d.]+)px/.exec(ctx.font)?.[1]);
      const spacing = Number.parseFloat(ctx.letterSpacing);
      const joined = spacing === 0 ? text.split("fi").length - 1 : 0;
      const count = [...text].length;
      const width = (count - joined) * size * 0.5 + (count - joined) * spacing;
      return {
        width,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: width,
        actualBoundingBoxAscent: size * 0.7,
        actualBoundingBoxDescent: 0,
      };
    },
  };
  return ctx as unknown as CanvasRenderingContext2D;
}
const content = (text: string, more: Partial<TextContent> = {}): TextContent =>
  ({
    type: "text",
    text,
    weight: 400,
    italic: false,
    size: 100,
    tracking: 0,
    leading: 1.2,
    align: "left",
    animators: [],
    ...more,
  }) as TextContent;

let family = 0;
const layout = (text: string, more: Partial<TextContent> = {}) =>
  layoutAtoms(context(), content(text, more), `f${family++}`).atoms;
/** Atoms as they are seen, left to right. */
const seen = (atoms: ReturnType<typeof layout>) =>
  [...atoms].sort((a, b) => a.x - b.x).map((a) => a.text);

describe("animated text in two directions", () => {
  it("counts Hebrew letters from the right, in reading order", () => {
    const atoms = layout("אבג abc");
    expect(atoms.map((a) => a.text)).toEqual(["א", "ב", "ג", "a", "b", "c"]);
    expect(seen(atoms)).toEqual(["a", "b", "c", "ג", "ב", "א"]);
    expect(atoms.map((a) => a.word)).toEqual([0, 0, 0, 1, 1, 1]);
    // The three from the right end on, then the space, then the Latin word from the left.
    expect(atoms[0]?.x).toBeCloseTo(300, 1);
    expect(atoms[3]?.x).toBeCloseTo(0, 1);
    expect(atoms[0]?.rtl).toBe(true);
    expect(atoms[3]).not.toHaveProperty("rtl");
  });

  it("keeps numbers upright among Hebrew, and mirrors brackets", () => {
    expect(seen(layout("אב 12"))).toEqual(["1", "2", "ב", "א"]);
    const bracketed = layout("אב (גד)");
    expect(bracketed.map((a) => a.text)).toEqual(["א", "ב", "(", "ג", "ד", ")"]);
    expect(seen(bracketed)).toEqual([")", "ד", "ג", "(", "ב", "א"]);
    expect(bracketed.filter((a) => a.rtl)).toHaveLength(6);
  });

  it("moves a joined Arabic word as one, the first on the right", () => {
    const atoms = layout("مرحبا بكم Rune");
    expect(atoms.map((a) => a.text)).toEqual(["مرحبا", "بكم", "R", "u", "n", "e"]);
    expect(seen(atoms)).toEqual(["R", "u", "n", "e", "بكم", "مرحبا"]);
  });

  it("orders a right-to-left word inside left-to-right text", () => {
    expect(seen(layout("ab גד ef"))).toEqual(["a", "b", "ד", "ג", "e", "f"]);
  });

  it("keeps a ligature of the font as one letter, unless the text is spaced out", () => {
    expect(layout("fin").map((a) => a.text)).toEqual(["fi", "n"]);
    expect(layout("fin").map((a) => a.x)).toEqual([0, expect.closeTo(50, 1)]);
    expect(layout("fin", { tracking: 0.1 }).map((a) => a.text)).toEqual(["f", "i", "n"]);
    expect(clusters(context(), "a fi", content("a fi"), "g")).toEqual(["a", " ", "fi"]);
  });

  it("gives each paragraph its own direction when it stands still", () => {
    const lines = layoutText(context(), content("שלום\nHello"), "h").lines;
    expect(lines.map((l) => l.rtl ?? false)).toEqual([true, false]);
    expect(layoutText(context(), content("Hello"), "h").lines[0]).not.toHaveProperty("rtl");
  });
});

describe("3D letters in two directions", () => {
  const root = createRequire(new URL("../../print/package.json", import.meta.url));
  const file = (subset: "hebrew" | "latin") => ({
    id: subset,
    bytes: new Uint8Array(
      readFileSync(
        join(
          dirname(root.resolve("@fontsource/noto-sans-hebrew/package.json")),
          "files",
          `noto-sans-hebrew-${subset}-400-normal.woff2`,
        ),
      ),
    ),
    weight: [400, 400] as [number, number],
  });

  it("are listed in reading order and stand from the right", () => {
    const { units } = letter(
      "אבג ab",
      facesFor([file("hebrew"), file("latin")], 400, false),
      false,
    );
    expect(units).toHaveLength(5);
    const x = units.map((u) => u.x);
    // א furthest right, then ב and ג; the Latin word on the left, left to right.
    expect(x[0]).toBeGreaterThan(x[1]!);
    expect(x[1]).toBeGreaterThan(x[2]!);
    expect(x[2]).toBeGreaterThan(x[4]!);
    expect(x[4]).toBeGreaterThan(x[3]!);
  });

  it("turn their brackets round, as flat text does", () => {
    const shapes = (text: string) =>
      letter(text, facesFor([file("hebrew"), file("latin")], 400, false), false)
        .units.sort((a, b) => a.x - b.x)
        .map((u) => String.fromCodePoint(...(u.glyphs[0]?.glyph.codePoints ?? [])));
    expect(shapes("(אבג)")).toEqual(["(", "ג", "ב", "א", ")"]);
    expect(shapes("«אב»")).toEqual(["«", "ב", "א", "»"]);
    expect(shapes("(ab)")).toEqual(["(", "a", "b", ")"]);
  });
});
