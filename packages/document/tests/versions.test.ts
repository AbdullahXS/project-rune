import { describe, expect, it } from "vitest";
import type { RuneDocument } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const CARD = "n_card0001";
const TITLE = "n_title001";
const SECTION = "n_sect0001";
const OTHER = "n_sect0002";

function start(): { then: RuneDocument; rootId: string } {
  const { doc, rootId } = fixture();
  const then = mustCommit(doc, [
    insert(rootId, {
      type: "section",
      id: SECTION,
      children: [
        {
          type: "frame",
          id: CARD,
          style: { base: { paddingTop: { token: "space.md" } } },
          children: [{ type: "heading", id: TITLE, props: { text: "Before", level: 3 } }],
        },
        { type: "text", id: "n_text0001", props: { text: "Stays" } },
      ],
    }),
    insert(rootId, { type: "section", id: OTHER, children: [] }),
  ]);
  return { then, rootId };
}
const text = (doc: RuneDocument, id: string) =>
  (doc.nodes[id]?.props as { text?: string } | undefined)?.text;
const edit = (nodeId: string, value: string) => ({
  type: "node.updateProps",
  params: { nodeId, props: { text: value } },
});
const restore = (document: RuneDocument, only: object = {}) => ({
  type: "version.restore",
  params: { document, ...only },
});

describe("bringing back an earlier version", () => {
  it("restores everything as one step that can be undone", () => {
    const { then } = start();
    const now = mustCommit(then, [
      edit(TITLE, "After"),
      { type: "node.delete", params: { nodeId: "n_text0001" } },
      { type: "meta.update", params: { name: "Renamed" } },
    ]);
    const back = mustCommit(now, [restore(then)]);
    expect({ ...back, meta: null }).toEqual({ ...then, meta: null });
    expect(back.meta.name).toBe("Test");
    // Untouched parts stay the same objects, so only what changed is drawn again.
    expect(back.nodes[OTHER]).toBe(now.nodes[OTHER]);
  });

  it("brings back one element and leaves later work alone", () => {
    const { then } = start();
    const now = mustCommit(then, [edit("n_text0001", "Later work"), edit(TITLE, "After")]);
    const changed = mustCommit(now, [restore(then, { nodeId: CARD })]);
    expect(text(changed, TITLE)).toBe("Before");
    expect(text(changed, "n_text0001")).toBe("Later work");

    const gone = mustCommit(now, [{ type: "node.delete", params: { nodeId: CARD } }]);
    const back = mustCommit(gone, [restore(then, { nodeId: CARD })]);
    expect(back.nodes[SECTION]?.children).toEqual([CARD, "n_text0001"]);
    expect(text(back, TITLE)).toBe("Before");
  });

  it("copies what has moved elsewhere instead of taking it away", () => {
    const { then } = start();
    const now = mustCommit(then, [
      { type: "node.move", params: { nodeId: TITLE, parentId: OTHER, index: 0 } },
      { type: "node.delete", params: { nodeId: CARD } },
    ]);
    const back = mustCommit(now, [restore(then, { nodeId: CARD })]);
    expect(back.nodes[OTHER]?.children).toEqual([TITLE]);
    const copy = back.nodes[CARD]?.children[0] as string;
    expect(copy).not.toBe(TITLE);
    expect(text(back, copy)).toBe("Before");
  });

  it("brings the deleted colour back with the element that uses it", () => {
    const { then } = start();
    const token = "space.keepme";
    const used = mustCommit(then, [
      { type: "token.upsert", params: { group: "space", key: "keepme", value: then.dna.space.md } },
      {
        type: "node.updateStyle",
        params: { nodeId: CARD, target: "base", set: { gap: { token } } },
      },
    ]);
    const now = mustCommit(used, [
      { type: "node.delete", params: { nodeId: CARD } },
      { type: "token.delete", params: { path: token } },
    ]);
    const back = mustCommit(now, [restore(used, { nodeId: CARD })]);
    expect((back.dna.space as Record<string, unknown>).keepme).toEqual(
      (used.dna.space as Record<string, unknown>).keepme,
    );
  });

  it("brings back a deleted page, with a free address if its own is taken", () => {
    const { then } = start();
    const two = mustCommit(then, [
      { type: "page.add", params: { name: "About", slug: "about", pageId: "p_about001" } },
    ]);
    const now = mustCommit(two, [
      { type: "page.delete", params: { pageId: "p_about001" } },
      {
        type: "page.add",
        params: { name: "New", slug: "about", pageId: "p_newone01", rootId: "n_newroot1" },
      },
    ]);
    const back = mustCommit(now, [restore(two, { pageId: "p_about001" })]);
    expect(back.pages.p_about001?.slug).toBe("about-2");
    expect(back.pageOrder).toHaveLength(3);
  });

  it("refuses damaged versions, impossible places and the AI", () => {
    const { then, rootId } = start();
    const bad = { ...then, nodes: {} };
    expect(failCode(then, [restore(bad)])).toBe("INVALID_PARAMS");
    const params = { nodeId: rootId };
    expect(failCode(then, [restore(then, params)])).toBe("INVALID_TARGET");
    const now = mustCommit(then, [{ type: "node.delete", params: { nodeId: SECTION } }]);
    expect(failCode(now, [restore(then, { nodeId: CARD })])).toBe("NOT_FOUND");
    expect(failCode(then, [restore(then)], "ai")).toBe("FORBIDDEN");
  });
});
