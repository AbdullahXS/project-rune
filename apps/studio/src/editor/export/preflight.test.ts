import { describe, expect, it } from "vitest";
import { effectivePpi, type Fact, preflight } from "./preflight.ts";
import { DEFAULT_PRINT } from "./print-settings.ts";

const fact = (nodeId: string, patch: Partial<Fact> = {}): Fact => ({
  nodeId,
  pageId: "p",
  box: { x: 100, y: 100, width: 200, height: 100 },
  page: { width: 600, height: 800 },
  paints: [],
  border: 0,
  effect: false,
  deadLink: false,
  ...patch,
});
const text = { size: 16, bold: false, colour: "#000000", behind: "#ffffff", family: "Geist" };

const run = (facts: Fact[], patch: Partial<Parameters<typeof preflight>[1]> = {}) =>
  preflight(facts, {
    format: "print",
    print: DEFAULT_PRINT,
    missingFonts: new Set(),
    ...patch,
  }).map((f) => [f.id, ...f.nodeIds]);

describe("preflight", () => {
  it("says nothing about sound work", () => {
    const sound = fact("a", { text, paints: ["#ff0000"], border: 1 });
    expect(run([sound])).toEqual([]);
  });

  it("measures a picture at its printed size", () => {
    const small = fact("p", { picture: { width: 100, height: 50, fit: "cover" } });
    // Shown twice as large as its pixels, on paper of 96 per inch.
    expect(effectivePpi(small, 96)).toBe(48);
    expect(run([small])).toEqual([["resolution", "p"]]);
    const large = fact("q", { picture: { width: 800, height: 400, fit: "cover" } });
    expect(effectivePpi(large, 96)).toBe(384);
  });

  it("finds missing bleed and offers it", () => {
    const edge = fact("e", { box: { x: 0, y: 0, width: 600, height: 50 }, paints: ["#000000"] });
    expect(run([edge])).toEqual([]);
    const found = preflight([edge], {
      format: "print",
      print: { ...DEFAULT_PRINT, bleed: 0 },
      missingFonts: new Set(),
    });
    expect(found[0]).toMatchObject({ id: "bleed", fix: { type: "print", patch: { bleed: 3 } } });
    const short = fact("s", { box: { x: 2, y: 100, width: 100, height: 50 }, paints: ["#000000"] });
    expect(run([short])).toEqual([["bleed", "s"]]);
  });

  it("finds text near the cut, thin lines, effects and dead links", () => {
    expect(run([fact("t", { text, box: { x: 4, y: 100, width: 90, height: 20 } })])).toEqual([
      ["edge", "t"],
    ]);
    expect(run([fact("l", { border: 0.2 })])).toEqual([["thin", "l"]]);
    expect(
      run([fact("h", { paints: ["#000000"], box: { x: 50, y: 50, width: 200, height: 0.2 } })]),
    ).toEqual([["thin", "h"]]);
    expect(run([fact("f", { effect: true })])).toEqual([["effects", "f"]]);
    expect(run([fact("k", { deadLink: true })], { format: "email" })).toEqual([["link", "k"]]);
  });

  it("counts ink only for four inks and against the limit", () => {
    const rich = fact("r", { paints: ["#102030"] });
    const cmyk = { ...DEFAULT_PRINT, colour: "cmyk" as const, inkLimit: 120 };
    expect(run([rich])).toEqual([]);
    expect(run([rich], { print: cmyk })).toEqual([["ink", "r"]]);
  });

  it("judges contrast by size and offers the better colour, and names missing fonts", () => {
    const faint = fact("c", { text: { ...text, colour: "#999999" } });
    const found = preflight([faint], {
      format: "pdf",
      print: DEFAULT_PRINT,
      missingFonts: new Set(["Geist"]),
    });
    expect(found.map((f) => f.id)).toEqual(["font", "contrast"]);
    expect(found[1]?.fix).toMatchObject({ set: { color: "#000000" } });
    // Over a picture nothing can be said.
    expect(run([fact("u", { text: { ...text, behind: null, colour: "#999999" } })])).toEqual([]);
  });
});
