import { commit, createDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { hrefForPage, pageForHref, pageLinks } from "./links.ts";

describe("prototype links", () => {
  it("follows page addresses and ignores everything else", () => {
    const base = createDocument({ name: "App", kind: "ui" });
    const home = base.pageOrder[0]!;
    const result = commit(
      base,
      [
        {
          type: "page.add",
          params: { pageId: "p_two", rootId: "n_two", name: "Two", slug: "two" },
        },
        {
          type: "node.insert",
          params: { parentId: base.pages[home]!.rootId, node: { id: "n_s", type: "section" } },
        },
        {
          type: "node.insert",
          params: {
            parentId: "n_s",
            node: { id: "n_b", type: "button", props: { label: "Go", href: "/two" } },
          },
        },
      ],
      { actor: "user" },
    );
    if (!result.ok) throw new Error(result.error.message);
    const doc = result.doc;
    expect(pageLinks(doc)).toEqual([{ nodeId: "n_b", from: home, to: "p_two" }]);
    expect(hrefForPage(doc, home)).toBe("/");
    expect(pageForHref(doc, "/")).toBe(home);
    expect(pageForHref(doc, "/two#part")).toBe("p_two");
    for (const href of [undefined, "https://example.com", "//two", "#part", "/missing"]) {
      expect(pageForHref(doc, href)).toBeNull();
    }
  });
});
