import {
  commit,
  createDocument,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { expect, it } from "vitest";
import { analyze } from "../src/index.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
function apply(doc: RuneDocument, ops: Operation[]): RuneDocument {
  const result = commit(doc, ops, { actor: "user" });
  if (!result.ok) throw new Error(`${result.error.opType}: ${result.error.message}`);
  return result.doc;
}
const button = (label: string, action?: unknown): NodeSpec =>
  ({
    type: "button",
    props: { label },
    ...(action !== undefined && { interactions: { click: [{ actions: [action] }] } }),
  }) as NodeSpec;
const fill = (parentId: string, ...children: NodeSpec[]) =>
  op("node.insert", { parentId, node: { type: "section", children } });

/** Home leads to Detail; Notice opens over Home. */
function app(detail: NodeSpec[], notice: NodeSpec[] = [], overlay = {}, kind = "ui") {
  const doc = createDocument({ name: "App", kind: kind as "ui", ids: sequentialIds() });
  const home = doc.pages[doc.pageOrder[0] as string]?.rootId as string;
  return apply(doc, [
    op("page.add", { pageId: "p_detail01", name: "Detail", slug: "detail", rootId: "n_detail001" }),
    op("page.add", { pageId: "p_notice01", name: "Notice", slug: "notice", rootId: "n_notice001" }),
    op("page.add", { pageId: "p_alone001", name: "Alone", slug: "alone", rootId: "n_alone0001" }),
    op("page.setOverlay", {
      pageId: "p_notice01",
      overlay: { position: "centre", closeEscape: false, closeOutside: false, ...overlay },
    }),
    fill(
      home,
      button("On", { do: "go", href: "/detail" }),
      button("Note", { do: "open", pageId: "p_notice01" }),
    ),
    fill("n_detail001", ...detail),
    fill("n_notice001", ...notice),
  ]);
}
const stuck = (doc: RuneDocument) =>
  analyze(doc)
    .filter((f) => f.rule === "dead-end")
    .map((f) => [f.pageId, f.severity, f.message]);
const close = button("Close", { do: "close" });

it("finds a screen and an overlay without a way out", () => {
  // A page that nothing leads to is not part of the prototype.
  expect(stuck(app([button("Buy")]))).toEqual([
    ["p_detail01", "warning", 'Nothing on "Detail" leads on or back'],
    ["p_notice01", "warning", '"Notice" cannot be closed'],
  ]);
  const website = app([button("Buy")], [close], {}, "website");
  expect(stuck(website)[0]?.slice(0, 2)).toEqual(["p_detail01", "info"]);
});

it.each([
  ["back", button("Back", { do: "back" })],
  ["another page", button("Home", { do: "go", href: "/" })],
  ["a link", { type: "link", props: { text: "Home", href: "/#top" } } as NodeSpec],
  [
    "another site",
    { type: "link", props: { text: "Shop", href: "https://example.com" } } as NodeSpec,
  ],
])("accepts %s as a way out", (_, way) => {
  expect(stuck(app([way], [close]))).toEqual([]);
});

it("does not accept a link to the same screen, or one that is hidden", () => {
  const here = button("Again", { do: "go", href: "/detail" });
  const hidden = { ...button("Back", { do: "back" }), hidden: true } as NodeSpec;
  expect(stuck(app([here, hidden], [close]))).toHaveLength(1);
});

it("counts what an overlay over the screen leads to", () => {
  const menu = button("Menu", { do: "open", pageId: "p_notice01" });
  expect(stuck(app([menu], [button("Home", { do: "go", href: "/" })]))).toEqual([]);
});

it("lets an overlay be closed beside it, by a key or by itself", () => {
  const back = button("Back", { do: "back" });
  expect(stuck(app([back], [], { closeOutside: true }))).toEqual([]);
  expect(stuck(app([back], [], { closeEscape: true }))).toEqual([]);
  const leaves = {
    type: "text",
    props: { text: "Saved" },
    interactions: { delay: { after: 900, rules: [{ actions: [{ do: "close" }] }] } },
  } as NodeSpec;
  expect(stuck(app([back], [leaves]))).toEqual([]);
});
