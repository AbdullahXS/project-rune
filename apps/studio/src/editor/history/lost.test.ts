import { commit, createDocument, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { lostElements } from "./lost.ts";

const apply = (doc: RuneDocument, type: string, params: object) => {
  const result = commit(doc, [{ type, params }], { actor: "user" });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
};

describe("what an earlier version still has", () => {
  it("names the outermost deleted elements that can come back", () => {
    const empty = createDocument({ name: "One" });
    const pageId = empty.pageOrder[0]!;
    const card = {
      type: "frame",
      id: "n_card0001",
      children: [{ type: "text", id: "n_text0001", props: { text: "Hi" } }],
    };
    const then = apply(empty, "node.insert", {
      parentId: empty.pages[pageId]!.rootId,
      node: { type: "section", id: "n_sect0001", children: [card] },
    });
    const ids = (now: RuneDocument) => lostElements(then, now, pageId).map((n) => n.id);
    expect(ids(then)).toEqual([]);
    expect(ids(apply(then, "node.delete", { nodeId: "n_text0001" }))).toEqual(["n_text0001"]);
    expect(ids(apply(then, "node.delete", { nodeId: "n_card0001" }))).toEqual(["n_card0001"]);
    expect(ids(empty)).toEqual(["n_sect0001"]);
  });
});
