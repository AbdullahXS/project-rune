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
];

describe("blocks", () => {
  it("covers every kind of part the insert library promises", () => {
    expect([...new Set(BLOCKS.map((b) => b.category))].sort()).toEqual([...CATEGORIES].sort());
    expect(new Set(BLOCKS.map((b) => b.id)).size).toBe(BLOCKS.length);
  });

  for (const block of BLOCKS) {
    it(`${block.id} inserts as a valid frame at any scale`, () => {
      for (const scale of [1, 3]) {
        const ids = sequentialIds();
        const doc = createDocument({ name: "b", ids });
        const rootId = doc.pages[doc.pageOrder[0]!]!.rootId;
        const assets = createAssetSink(doc.dna, ids);
        const node = block.build({ dna: doc.dna, assets, scale });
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
