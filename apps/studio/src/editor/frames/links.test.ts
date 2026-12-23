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
          params: { pageId: "p_secondpage", rootId: "n_secondroot", name: "Two", slug: "two" },
        },
        {
          type: "node.insert",
          params: {
            parentId: base.pages[home]!.rootId,
            node: { id: "n_section1", type: "section" },
          },
        },
        {
          type: "node.insert",
          params: {
            parentId: "n_section1",
            node: { id: "n_button1", type: "button", props: { label: "Go", href: "/two" } },
          },
        },
      ],
      { actor: "user" },
    );
    if (!result.ok) throw new Error(result.error.message);
    const doc = result.doc;
    expect(pageLinks(doc)).toEqual([{ nodeId: "n_button1", from: home, to: "p_secondpage" }]);
    expect(hrefForPage(doc, home)).toBe("/");
    expect(pageForHref(doc, "/")).toBe(home);
    expect(pageForHref(doc, "/two#part")).toBe("p_secondpage");
    for (const href of [undefined, "https://example.com", "//two", "#part", "/missing"]) {
      expect(pageForHref(doc, href)).toBeNull();
    }
  });
});
