import { commit, createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { BLOCKS } from "../src/blocks.ts";
import { createAssetSink } from "../src/index.ts";

const CATEGORIES = [
  "Buttons",
  "Inputs",
  "Toggles",
  "Tabs",
  "Tables",
  "Cards",
  "Navigation",
  "Dialogs",
  "Empty states",
  "Charts",
  "Badges",
  "Frames",
  "Dividers",
  "Text",
  "Callouts",
  "Headers",
  "Footers",
  "Products",
  "Offers",
  "Prices",
  "Lists",
  "Dates",
  "Details",
  "Notes",
  "Trust",
  "Prompts",
  "Lockups",
  "Brand sheets",
  "Captions",
  "Photo layouts",
  "Scenery",
  "Repeats",
  "Slides",
  "Label facts",
];

const WORKSPACES = [
  "email",
  "logo",
  "social",
  "ads",
  "photo",
  "illustration",
  "pattern",
  "presentation",
  "print",
  "document",
  "packaging",
  "video",
  "motion",
  "three-d",
];

describe("blocks", () => {
  it("covers every kind of part the insert library promises", () => {
    expect([...new Set(BLOCKS.map((b) => b.category))].sort()).toEqual([...CATEGORIES].sort());
    expect(new Set(BLOCKS.map((b) => b.id)).size).toBe(BLOCKS.length);
    expect(new Set(BLOCKS.map((b) => b.name)).size).toBe(BLOCKS.length);
  });

  it("gives every kind of work its own set of parts", () => {
    const sets = WORKSPACES.map((w) =>
      BLOCKS.filter((b) => b.suits.includes(w))
        .map((b) => b.id)
        .sort(),
    );
    for (const [i, set] of sets.entries())
      expect(set.length, WORKSPACES[i]).toBeGreaterThanOrEqual(10);
    expect(new Set(sets.map(String)).size).toBe(WORKSPACES.length);
  });

  for (const block of BLOCKS) {
    it(`${block.id} inserts as a valid frame at any scale and width`, () => {
      for (const [scale, maxWidth] of [[1], [3], [3, 120]] as const) {
        const ids = sequentialIds();
        const doc = createDocument({ name: "b", ids });
        const rootId = doc.pages[doc.pageOrder[0]!]!.rootId;
        const assets = createAssetSink(doc.dna, ids);
        const node = block.build({ dna: doc.dna, assets, scale, ...(maxWidth && { maxWidth }) });
        const width = Number(node.style?.base?.width ?? 0);
        expect(width).toBeLessThanOrEqual(maxWidth ?? block.width * scale);
        const result = commit(
          doc,
          [
            ...assets.operations(),
            {
              type: "node.insert",
              params: { parentId: rootId, node: { type: "section", children: [node] } },
            },
          ],
          { actor: "user", ids },
        );
        expect(result.ok ? "" : result.error.message).toBe("");
      }
    });
  }
});
