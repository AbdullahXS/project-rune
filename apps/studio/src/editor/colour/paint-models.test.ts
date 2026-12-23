import { createDocument, type StyleProps, StylePropsSchema, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  depthLayers,
  type Effect,
  newEffect,
  readDepth,
  readEffects,
  shadowPresets,
  writeEffects,
} from "./effects.ts";
import {
  colourAt,
  convertFill,
  type Fill,
  gradientPresets,
  moodsOf,
  readFills,
  reversed,
  writeFills,
} from "./fills.ts";
import { recolourToken } from "./token-colour.ts";

const { dna } = createDocument({ name: "T", ids: sequentialIds() });
const accent = { token: "color.accent" };
const linear: Fill = {
  type: "gradient",
  gradient: {
    type: "linear",
    angle: 90,
    stops: [
      { color: accent, at: 0 },
      { color: "transparent", at: 100 },
    ],
  },
};
const solid: Fill = { type: "solid", color: accent };

/** What an element has after a change, on top of what it takes over. */
const after = (change: { set?: StyleProps }, wider: StyleProps = {}): StyleProps => {
  const out = { ...wider, ...change.set };
  expect(StylePropsSchema.safeParse(change.set ?? {}).success).toBe(true);
  return out;
};

describe("fills", () => {
  it("keeps to the single properties for as long as they can hold the paints", () => {
    expect(writeFills([linear, solid], null)).toEqual({
      set: {
        backgroundColor: accent,
        backgroundGradient: (linear as { gradient: object }).gradient,
      },
      unset: ["backgroundAsset", "backgroundLayers"],
    });
    expect(writeFills([], null)).toEqual({
      unset: ["backgroundColor", "backgroundGradient", "backgroundAsset", "backgroundLayers"],
    });
  });

  it("reads back exactly what it wrote, at every screen size", () => {
    const lists: Fill[][] = [
      [],
      [solid],
      [linear, solid],
      [solid, linear],
      [{ ...solid, hidden: true }],
      [linear, { type: "pattern", pattern: "dots", color: "#112233", size: 20, weight: 2 }, solid],
      [{ ...solid, blend: "multiply" }, solid],
    ];
    const base = after(writeFills([linear, solid], null));
    for (const list of lists) {
      expect(readFills(after(writeFills(list, null)))).toEqual(list);
      expect(readFills(after(writeFills(list, base), base))).toEqual(list);
    }
  });

  it("changes kind, reverses and samples without losing colours", () => {
    const conic = convertFill(dna, linear, "conic");
    expect(conic).toMatchObject({ type: "gradient", gradient: { type: "conic", angle: 90 } });
    expect(convertFill(dna, linear, "solid")).toEqual(solid);
    expect(
      reversed([
        { color: "#111111", at: 0 },
        { color: "#222222", at: 30 },
      ]),
    ).toEqual([
      { color: "#222222", at: 70 },
      { color: "#111111", at: 100 },
    ]);
    const stops = [
      { color: "#000000", at: 0 },
      { color: "#ffffff", at: 100 },
    ];
    expect(colourAt(dna, stops, 50)).toBe("#808080");
    expect(colourAt(dna, stops, 100)).toBe("#ffffff");
  });

  it("offers presets and moods that are valid styles", () => {
    expect(gradientPresets(dna).length).toBeGreaterThan(1);
    for (const mood of moodsOf(dna)) after(writeFills(mood.layers, null));
  });
});

describe("effects", () => {
  const all = (["glow", "drop", "inner", "depth", "shape", "blur", "adjust"] as const).map((k) =>
    newEffect(k, "#3d5afe"),
  ) as Effect[];
  const rest = (["backdrop", "mask"] as const).map((k) => newEffect(k, "#3d5afe")) as Effect[];
  const kinds = (style: StyleProps) => readEffects(style).map((e) => [e.kind, e.hidden]);

  it("reads back what it wrote, hidden effects too, at every screen size", () => {
    const list = [...all, ...rest];
    const base = after(writeEffects(list, null));
    expect(kinds(base)).toEqual(list.map((e) => [e.kind, false]));
    const off = list.map((e) => ({ ...e, hidden: true }));
    for (const wider of [null, base]) {
      const style = after(writeEffects(off, wider), wider ?? {});
      expect(kinds(style).sort()).toEqual(off.map((e) => [e.kind, true]).sort());
      expect(style.filter?.dropShadow).toBeUndefined();
    }
    expect(readEffects(after(writeEffects([], base), base))).toEqual([]);
    expect(writeEffects([], null).set).toBeUndefined();
  });

  it("makes depth from a height and finds the height again", () => {
    for (const height of [1, 7, 40, 100]) {
      for (const light of [0, 45, 180, 315]) {
        const depth = { height, light, strength: 9, colour: "#102030" };
        expect(readDepth(depthLayers(depth))).toEqual(depth);
      }
    }
    const [first, ...others] = depthLayers({ height: 9, light: 0, strength: 5, colour: "#000000" });
    if (!first) throw new Error("no layers");
    expect(readDepth([{ ...first, blur: 3 }, ...others])).toBeNull();
    for (const p of shadowPresets("#3d5afe")) after({ set: { boxShadow: p.layers } });
  });
});

describe("a design-system colour changed everywhere", () => {
  it("takes its letters along, and gives them back", () => {
    const value = (ops: ReturnType<typeof recolourToken>, key: string) =>
      ops
        .map((o) => o.params as { key: string; value: { value: string } })
        .find((p) => p.key === key)?.value.value;
    const light = recolourToken(dna, dna, "accent", "#ffe680", true);
    expect(value(light, "accent")).toBe("#ffe680");
    expect(value(light, "onAccent")).not.toBe(dna.color.onAccent?.value);
    const later = structuredClone(dna);
    if (later.color.onAccent) later.color.onAccent.value = value(light, "onAccent") as string;
    expect(value(recolourToken(later, dna, "accent", "#102080", true), "onAccent")).toBe("#FFFFFF");
    expect(recolourToken(dna, dna, "accent", "#ffe680", false)).toHaveLength(1);
  });
});
