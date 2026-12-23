import { commit, createId, type RuneDocument, validateDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { scorePage } from "../src/score.ts";
import { suggest } from "../src/suggest.ts";
import { graphic, site, ui } from "./fixtures.ts";

const apply = (doc: RuneDocument, ops: Parameters<typeof commit>[1]) => {
  const r = commit(doc, ops, { actor: "user", ids: createId, maxOps: 2000 });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};

/** A design with the faults people actually make. */
function spoil(doc: RuneDocument) {
  const copy = structuredClone(doc);
  const texts = Object.values(copy.nodes).filter((n) => n.type === "heading" || n.type === "text");
  const [a, b] = texts;
  Object.assign(a!.style.base, { color: copy.dna.color.bg!.value });
  Object.assign((b ?? a)!.style.base, { fontSize: 200 });
  return copy;
}

describe("suggestions", () => {
  for (const [name, doc] of [
    ["launch", graphic("gfx-launch")],
    ["invoice", graphic("gfx-invoice")],
    ["banking", ui("ui-banking")],
    ["website", site("restaurant")],
  ] as const) {
    it(`raise the score of a spoiled ${name}, each on its own, without changing it`, () => {
      const broken = spoil(doc);
      const snapshot = structuredClone(broken);
      const page = broken.pageOrder[0]!;
      const { score, suggestions } = suggest(broken, page);
      expect(broken).toEqual(snapshot);
      expect(suggestions.length).toBeGreaterThan(0);
      for (const s of suggestions) {
        const fixed = apply(broken, s.operations);
        expect(validateDocument(fixed).ok, s.reason).toBe(true);
        const after = scorePage(fixed, page);
        expect(after.metrics[s.metric].score, s.reason).toBeGreaterThan(
          score.metrics[s.metric].score,
        );
        expect(after.overall, s.reason).toBeGreaterThanOrEqual(score.overall - 0.002);
        expect(s.nodeIds.length, s.reason).toBeGreaterThan(0);
      }
    }, 60_000);
  }

  it("leaves locked layers alone and says nothing about a clean design", () => {
    const broken = spoil(graphic("gfx-launch"));
    for (const n of Object.values(broken.nodes)) if (n.type === "heading") n.locked = true;
    const found = suggest(broken, broken.pageOrder[0]!).suggestions;
    expect(found.flatMap((s) => s.nodeIds).filter((id) => broken.nodes[id]?.locked)).toEqual([]);
    expect(
      suggest(graphic("gfx-menu-bistro"), graphic("gfx-menu-bistro").pageOrder[0]!).suggestions
        .length,
    ).toBeLessThan(3);
  });
});
