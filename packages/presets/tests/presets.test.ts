import {
  commit,
  defaultDNA,
  type Operation,
  type VisualDNA,
  VisualDNASchema,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  checkPalette,
  contrastRatio,
  PALETTES,
  paletteOperations,
  RADIUS_PRESETS,
  radiusOperations,
  SPACING_PRESETS,
  spacingOperations,
  TYPE_PAIRINGS,
  TYPE_SCALES,
  typePairingOperations,
  typeScaleOperations,
} from "../src/index.ts";
import { applyAndUndo, newDoc } from "./helpers.ts";

describe("catalogues", () => {
  it("meets size requirements", () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(24);
    expect(PALETTES.filter((p) => p.mode === "light").length).toBeGreaterThanOrEqual(10);
    expect(PALETTES.filter((p) => p.mode === "dark").length).toBeGreaterThanOrEqual(10);
    expect(TYPE_PAIRINGS.length).toBeGreaterThanOrEqual(12);
    expect(TYPE_SCALES.length).toBeGreaterThanOrEqual(4);
    expect(SPACING_PRESETS).toHaveLength(3);
    expect(RADIUS_PRESETS).toHaveLength(3);
  });
  it("has unique ids", () => {
    for (const list of [PALETTES, TYPE_PAIRINGS, TYPE_SCALES, SPACING_PRESETS, RADIUS_PRESETS]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
  });
  it("palettes pass the contrast audit and mode matches bg", () => {
    for (const p of PALETTES) {
      for (const c of checkPalette({ ...p.colors })) {
        expect(c.ok, `${p.id}: ${c.role} = ${c.ratio.toFixed(2)}`).toBe(true);
      }
      expect(p.colors.bg).toMatch(/^#[0-9A-F]{6}$/);
      const bgIsLight =
        contrastRatio(p.colors.bg, "#000000") > contrastRatio(p.colors.bg, "#FFFFFF");
      expect(bgIsLight, p.id).toBe(p.mode === "light");
      expect(
        contrastRatio(p.colors.text, p.colors.surface),
        `${p.id} text/surface`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("fonts use schema-valid google families", () => {
    for (const t of TYPE_PAIRINGS) {
      for (const f of [t.display, t.body, t.mono]) {
        if (!f) continue;
        expect(f.family).toMatch(/^[A-Za-z0-9][A-Za-z0-9 -]*$/);
        expect(f.weights.length).toBeGreaterThan(0);
        for (const w of f.weights) expect(w % 100 === 0 && w >= 100 && w <= 900).toBe(true);
      }
    }
  });
});

describe("operations apply as one valid, undoable commit", () => {
  const doc = newDoc();
  const check = (ops: Operation[]) => {
    const next = applyAndUndo(doc, ops);
    expect(VisualDNASchema.safeParse(next.dna).success).toBe(true);
    return next.dna;
  };

  it.each(PALETTES.map((p) => [p.id, p] as const))("palette %s", (_, p) => {
    const dna = check(paletteOperations(doc.dna, { ...p.colors }));
    expect(dna.color.bg?.value).toBe(p.colors.bg);
    expect(dna.color.onAccent).toEqual({ value: p.colors.onAccent, role: "on-accent" });
    expect(Object.keys(dna.color)).toEqual(Object.keys(defaultDNA().color));
  });

  it.each(TYPE_PAIRINGS.map((t) => [t.id, t] as const))("pairing %s", (_, t) => {
    const dna = check(typePairingOperations(doc.dna, t));
    expect(dna.font.display?.family).toBe(t.display.family);
    expect(dna.font.body?.family).toBe(t.body.family);
    for (const style of Object.values(dna.text)) {
      const font = dna.font[style.font];
      expect(font).toBeDefined();
      expect(font?.weights).toContain(style.weight);
    }
  });

  it.each(TYPE_SCALES.map((s) => [s.id, s] as const))("scale %s", (_, s) => {
    const dna = check(typeScaleOperations(doc.dna, s));
    const t = dna.text;
    expect(t.body?.size).toBe(s.baseSize);
    const order = ["body", "h3", "h2", "h1", "display"].map((k) => t[k]?.size as number);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(new Set(order).size).toBe(5);
    expect(t.small?.size).toBeLessThan(t.body?.size as number);
    expect(t.label?.size).toBeLessThan(t.small?.size as number);
    expect(t.h1?.font).toBe("display");
  });

  it.each(SPACING_PRESETS.map((s) => [s.id, s] as const))("spacing %s", (_, s) => {
    const dna = check(spacingOperations(doc.dna, s));
    expect(dna.space.md).toBe(4 * s.base);
    expect(dna.layout.sectionPadding.desktop).toBe(24 * s.base);
  });

  it.each(RADIUS_PRESETS.map((r) => [r.id, r] as const))("radius %s", (_, r) => {
    const dna = check(radiusOperations(doc.dna, r));
    expect(dna.radius.md).toBe(r.values.md);
  });

  it("regular spacing and soft radius reproduce defaultDNA (no-ops)", () => {
    expect(spacingOperations(doc.dna, SPACING_PRESETS[1] as never)).toEqual([]);
    expect(radiusOperations(doc.dna, RADIUS_PRESETS[1] as never)).toEqual([]);
  });

  it("works after a non-default pairing with single-weight fonts, and survives switching back", () => {
    const poster = TYPE_PAIRINGS.find((t) => t.id === "archivo-poster") as never;
    const inter = TYPE_PAIRINGS[0] as never;
    const a = commit(doc, typePairingOperations(doc.dna, poster), { actor: "user" });
    if (!a.ok) throw new Error("fail");
    expect(a.doc.dna.text.h1?.weight).toBe(400);
    const b = commit(a.doc, typePairingOperations(a.doc.dna, inter), { actor: "user" });
    if (!b.ok) throw new Error("fail");
    expect(b.doc.dna.text.h1?.weight).toBe(700);
    expect(b.doc.dna.text).toEqual(defaultDNA().text);
  });

  it("is deterministic", () => {
    const t = TYPE_PAIRINGS[3] as never;
    expect(typePairingOperations(doc.dna, t)).toEqual(typePairingOperations(doc.dna, t));
    const dna: VisualDNA = structuredClone(doc.dna);
    typeScaleOperations(dna, TYPE_SCALES[2] as never);
    expect(dna).toEqual(doc.dna);
  });
});
