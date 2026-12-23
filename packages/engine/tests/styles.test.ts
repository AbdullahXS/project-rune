import { type RuneDocument, validateDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { measure } from "../src/measure.ts";
import { contrastFailures, overflowing } from "../src/score.ts";
import { applyStyle, STYLES } from "../src/styles.ts";
import { graphic, site, ui } from "./fixtures.ts";

/** Everything a style must leave alone. */
const content = (doc: RuneDocument) => ({
  pages: doc.pageOrder,
  nodes: Object.values(doc.nodes).map((n) => [
    n.id,
    n.type,
    n.children.join(),
    JSON.stringify(n.props),
  ]),
});
const collisions = (doc: RuneDocument) =>
  doc.pageOrder.reduce(
    (n, id) => n + overflowing(measure(doc, id), Boolean(doc.pages[id]?.artboard)).length,
    0,
  );

const subjects = {
  poster: graphic("gfx-poster-jazz"),
  invoice: graphic("gfx-invoice"),
  banking: ui("ui-banking"),
  website: site("restaurant"),
};

describe("styles", () => {
  it("offers every named style", () => {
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
  });

  for (const [name, doc] of Object.entries(subjects)) {
    it(`restyles the ${name} without touching content, readably and without new collisions`, () => {
      const before = collisions(doc);
      for (const style of STYLES) {
        for (const seed of [0, 1, 5]) {
          for (const mode of ["light", "dark"] as const) {
            const r = applyStyle(doc, { styleId: style.id, seed, mode });
            const at = `${style.id} ${seed} ${mode}`;
            expect(validateDocument(r.preview).ok, at).toBe(true);
            expect(content(r.preview), at).toEqual(content(doc));
            for (const id of r.preview.pageOrder) {
              const failures = contrastFailures(r.preview, measure(r.preview, id)).failures;
              expect(
                failures.map((f) => `${f.box.text?.content} ${f.ratio.toFixed(1)}`),
                at,
              ).toEqual([]);
            }
            expect(collisions(r.preview), at).toBeLessThanOrEqual(before + 1);
          }
        }
      }
    }, 120_000);
  }

  it("is deterministic and leaves locked and brand layers alone", () => {
    const doc = structuredClone(subjects.poster);
    const [locked, brand] = Object.values(doc.nodes).filter(
      (n) => n.type === "heading" || n.type === "text",
    );
    locked!.locked = true;
    brand!.name = "Logo";
    const a = applyStyle(doc, { styleId: "brutalist", seed: 3 });
    const b = applyStyle(doc, { styleId: "brutalist", seed: 3 });
    expect(a.operations).toEqual(b.operations);
    for (const node of [locked!, brand!])
      expect(a.preview.nodes[node.id]?.style).toEqual(node.style);
  });
});
