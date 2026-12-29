/** Each kind of work shows what it needs first, and nothing is out of reach. */

import { BLOCKS } from "@rune/patterns/blocks";
import { describe, expect, it } from "vitest";
import { allPanels } from "../editor/extensions.ts";
import { visibleEntries } from "../features/projects/new-project-state.ts";
import { STOCK_KINDS } from "../stock/kinds.ts";
import { WORKSPACES } from "./registry.ts";
import { foldedSections, panelsFor, SETUPS, stockKindsFor } from "./setup.ts";

const ids = WORKSPACES.map((w) => w.id);
const pages = ids.filter((id) => !SETUPS[id].film);
const same = (
  of: (id: (typeof ids)[number]) => unknown,
  among: readonly (typeof ids)[number][],
) => {
  const seen = new Map<string, string[]>();
  for (const id of among) {
    const key = JSON.stringify(of(id));
    seen.set(key, [...(seen.get(key) ?? []), id]);
  }
  return [...seen.values()].filter((v) => v.length > 1);
};

describe("set-up of the kinds of work", () => {
  it("no two show the same tools, layers and material", () => {
    expect(same((id) => [SETUPS[id].tools, SETUPS[id].layers], ids)).toEqual([]);
    expect(same((id) => SETUPS[id].find, ids)).toEqual([]);
  });
  it("offers every panel, its own first and the rest under More", () => {
    const all = allPanels();
    for (const id of ids) {
      const { shown, more } = panelsFor(id, all);
      expect([...shown, ...more].map((p) => p.id).sort(), id).toEqual(all.map((p) => p.id).sort());
      expect(
        shown.map((p) => p.id),
        id,
      ).toEqual(expect.arrayContaining(["history", "quality"]));
      for (const wanted of SETUPS[id].panels)
        expect(
          shown.map((p) => p.id),
          id,
        ).toContain(wanted);
    }
    const shows = (panel: string) =>
      ids.filter((id) => panelsFor(id, all).shown.some((p) => p.id === panel));
    expect(shows("packaging")).toEqual(["packaging"]);
    expect(shows("code")).toEqual(["website", "app"]);
    expect(shows("sprites")).toEqual(["illustration"]);
  });
  it("has at least twelve templates for each, and a full first tab in Insert", () => {
    for (const id of ids) {
      expect(visibleEntries(id, "", "").length, id).toBeGreaterThanOrEqual(12);
      if (SETUPS[id].insert[0] !== "work") continue;
      expect(BLOCKS.filter((b) => b.suits.includes(id)).length, id).toBeGreaterThanOrEqual(10);
    }
  });
  it("lists every kind of material, its own first", () => {
    for (const id of ids) {
      const { first, more } = stockKindsFor(id);
      expect(first.length, id).toBeGreaterThan(2);
      expect([...first, ...more].map((k) => k.id).sort(), id).toEqual(
        STOCK_KINDS.map((k) => k.id).sort(),
      );
    }
    expect(stockKindsFor("video").first[0]?.id).toBe("music");
    expect(stockKindsFor("three-d").first[0]?.id).toBe("scene");
  });
  it("folds what belongs to other work, and never what the work is about", () => {
    for (const id of pages) {
      const folded = foldedSections(id);
      const live = ["website", "app", "presentation"].includes(id);
      expect(folded.has("interactions"), id).toBe(!live);
      expect(folded.has("layout"), id).toBe(false);
    }
    expect(foldedSections("document").has("table")).toBe(false);
    expect(foldedSections("logo").has("table")).toBe(true);
  });
});
