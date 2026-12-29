import { type RuneDocument, validateDocument } from "@rune/document";
import { DESIGNS } from "@rune/patterns/graphic";
import { UI_SCREENS } from "@rune/patterns/ui";
import { describe, expect, it } from "vitest";
import { crossings } from "../src/legibility.ts";
import { measure } from "../src/measure.ts";
import { contrastFailures, overflowing } from "../src/score.ts";
import { applyStyle, collisions as count, STYLES } from "../src/styles.ts";
import { graphic, site, ui } from "./fixtures.ts";

/** Everything a style must leave alone; its own ornaments are not content. */
const content = (doc: RuneDocument) => {
  const ornaments = new Set(
    Object.values(doc.nodes)
      .filter((n) => n.name === "Style ornament")
      .map((n) => n.id),
  );
  return {
    pages: doc.pageOrder,
    nodes: Object.values(doc.nodes)
      .filter((n) => !ornaments.has(n.id))
      .map((n) => [
        n.id,
        n.type,
        n.children.filter((c) => !ornaments.has(c)).join(),
        JSON.stringify(n.props),
      ])
      .sort(),
  };
};
const collisions = (doc: RuneDocument) => count(doc, doc.pageOrder);

/** Texts that collide, spill or cross artwork, by page. */
const troubled = (doc: RuneDocument) =>
  doc.pageOrder.flatMap((id) => {
    const m = measure(doc, id);
    return [...overflowing(m, true), ...crossings(doc, m).map((c) => c.box)].map(
      (b) => b.text?.content ?? b.id,
    );
  });

const FULL = process.env.RUNE_FULL === "1";
const templates = [
  ...Object.keys(DESIGNS).map((id) => [id, graphic(id)] as const),
  ...Object.keys(UI_SCREENS).map((id) => [id, ui(id)] as const),
];

const collisionsBefore = templates.map(([, doc]) => collisions(doc));

describe("styles on every template", () => {
  it("offers every named style, each with its own ground and colours", () => {
    expect(STYLES.map((s) => s.id)).toEqual([
      "minimalist",
      "modern",
      "corporate",
      "editorial",
      "luxury",
      "vintage",
      "retro",
      "brutalist",
      "scandinavian",
      "contemporary",
      "creative",
      "experimental",
    ]);
    expect(
      new Set(STYLES.map((s) => s.colors[s.ground][0]!.bg + s.colors[s.ground][0]!.accent)).size,
    ).toBe(12);
    expect(STYLES.filter((s) => s.ground === "dark").map((s) => s.id)).toEqual([
      "luxury",
      "creative",
    ]);
  });

  for (const [s, style] of STYLES.entries()) {
    it(
      `${style.id}: words keep their place, readably, and content is untouched`,
      () => {
        const bad: string[] = [];
        for (const [i, [name, doc]] of templates.entries()) {
          const before = collisionsBefore[i]!;
          // Every template in every style; the other palette and the dark mode take turns, or with
          // RUNE_FULL=1 are both looked at, as before a release.
          for (const seed of FULL ? [0, 1, 6] : [0, (i + s) % 2 ? 1 : 6]) {
            const r = applyStyle(doc, {
              styleId: style.id,
              seed,
              ...(seed === 6 && { mode: "dark" as const }),
            });
            const at = `${name} ${seed}`;
            if (collisions(r.preview) > before)
              bad.push(`${at}: ${troubled(r.preview).join(" | ")}`);
            for (const id of r.preview.pageOrder) {
              const faint = contrastFailures(r.preview, measure(r.preview, id)).failures;
              if (faint.length) bad.push(`${at}: faint ${faint[0]!.box.text!.content}`);
            }
            if (seed === 0) {
              expect(validateDocument(r.preview).ok, at).toBe(true);
              expect(content(r.preview), at).toEqual(content(doc));
            }
          }
        }
        expect(bad).toEqual([]);
      },
      FULL ? 900_000 : 300_000,
    );
  }

  it("works on a website, is deterministic and leaves locked and brand layers alone", () => {
    const web = site("restaurant");
    const styled = applyStyle(web, { styleId: "editorial" });
    expect(validateDocument(styled.preview).ok).toBe(true);
    expect(content(styled.preview)).toEqual(content(web));

    const doc = structuredClone(graphic("gfx-poster-jazz"));
    const [locked, brand] = Object.values(doc.nodes).filter(
      (n) => n.type === "heading" || n.type === "text",
    );
    locked!.locked = true;
    brand!.name = "Logo";
    const a = applyStyle(doc, { styleId: "brutalist", seed: 3 });
    const b = applyStyle(doc, { styleId: "brutalist", seed: 3 });
    expect({ ...a, operations: a.operations.length }).toEqual({
      ...b,
      operations: b.operations.length,
      preview: a.preview,
    });
    for (const node of [locked!, brand!])
      expect(a.preview.nodes[node.id]?.style).toEqual(node.style);
  });

  it("replaces its own ornaments instead of piling them up", () => {
    const doc = graphic("gfx-quote");
    const marks = (d: RuneDocument) =>
      Object.values(d.nodes).filter((n) => n.name === "Style ornament").length;
    const once = applyStyle(doc, { styleId: "brutalist" }).preview;
    expect(marks(applyStyle(once, { styleId: "brutalist" }).preview)).toBe(marks(once));
    expect(marks(applyStyle(once, { styleId: "scandinavian" }).preview)).toBe(0);
  });
});
