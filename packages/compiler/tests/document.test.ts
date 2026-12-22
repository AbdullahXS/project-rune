import { createDocument, type RuneDocument, type RuneNode, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { compileNodeCss, compilePageCss, nodeClass } from "../src/index.ts";

function build(): { doc: RuneDocument; pageId: string; ids: Record<string, string> } {
  const doc = createDocument({
    name: "t",
    ids: sequentialIds(),
    now: "2026-01-01T00:00:00.000Z",
  });
  const pageId = doc.pageOrder[0] as string;
  const rootId = (doc.pages[pageId] as { rootId: string }).rootId;
  const mk = (n: number): string => `n_test${String(100 + n).padStart(6, "0")}`;
  const [sec, head, text] = [mk(1), mk(2), mk(3)] as [string, string, string];
  const add = (node: RuneNode) => {
    doc.nodes[node.id] = node;
  };
  add({
    id: sec,
    type: "section",
    parentId: rootId,
    children: [head, text],
    props: {},
    style: {
      base: { paddingTop: { token: "space.xl" } },
      tablet: { paddingTop: { token: "space.lg" } },
      mobile: { paddingTop: 8 },
    },
  });
  add({
    id: head,
    type: "heading",
    parentId: sec,
    children: [],
    props: { text: "Hi", level: 1 },
    style: {
      base: { textStyle: { token: "text.h1" } },
      tablet: { fontSize: 36 },
      mobile: { fontSize: 28 },
      hover: { color: { token: "color.accent" } },
    },
  });
  add({
    id: text,
    type: "text",
    parentId: sec,
    children: [],
    props: { text: "x" },
    hidden: true,
    style: { base: { color: "#000000" } },
  });
  (doc.nodes[rootId] as RuneNode).children.push(sec);
  return { doc, pageId, ids: { rootId, sec, head, text } };
}

describe("compilePageCss", () => {
  const { doc, pageId, ids } = build();
  const css = compilePageCss(doc, pageId, { mode: "canvas" });

  it("nodeClass", () => {
    expect(nodeClass("n_abc")).toBe("r-n_abc");
  });
  it("orders tokens, prelude, body, base, hover, tablet, mobile", () => {
    const idx = (s: string) => css.indexOf(s);
    const order = [
      ":root{",
      "box-sizing:border-box",
      "body{background:var(--color-bg);color:var(--color-text);font-family:var(--text-body-font);}",
      `.r-${ids.rootId}{min-height:100%;}`,
      `.r-${ids.sec}{padding-top:var(--space-xl);}`,
      `.r-${ids.head}:hover{`,
      "@media (max-width:1024px){",
      "@media (max-width:640px){",
    ].map(idx);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it("has exactly one tablet and one mobile block", () => {
    expect(css.match(/@media \(max-width:1024px\)/g)).toHaveLength(1);
    expect(css.match(/@media \(max-width:640px\)/g)).toHaveLength(1);
    const tablet = css.slice(
      css.indexOf("@media (max-width:1024px)"),
      css.indexOf("@media (max-width:640px)"),
    );
    expect(tablet).toContain(`.r-${ids.sec}{padding-top:var(--space-lg);}`);
    expect(tablet).toContain(`.r-${ids.head}{font-size:36px;}`);
  });
  it("hidden becomes display:none", () => {
    expect(css).toContain(`.r-${ids.text}{color:#000000;display:none;}`);
  });
  it("keeps hidden nodes hidden even when a breakpoint sets display", () => {
    const { doc: d, pageId: pid, ids: i } = build();
    const node = d.nodes[i.text as string] as RuneNode;
    node.style.mobile = { display: "flex", color: "#111111" };
    const out = compilePageCss(d, pid, { mode: "canvas" });
    const mobile = out.slice(out.indexOf("@media (max-width:640px)"));
    expect(mobile).toContain(`.r-${i.text}{color:#111111;}`);
    expect(mobile).not.toContain("display:flex");
  });
  it("is deterministic and mode-identical", () => {
    expect(compilePageCss(doc, pageId, { mode: "canvas" })).toBe(css);
    expect(compilePageCss(doc, pageId, { mode: "export" })).toBe(css);
  });
  it("throws on unknown page", () => {
    expect(() => compilePageCss(doc, "p_nope", { mode: "canvas" })).toThrow();
  });
  it("compileNodeCss wraps its own media", () => {
    const out = compileNodeCss(doc.nodes[ids.head as string] as RuneNode, {
      breakpoints: { tablet: 1024, mobile: 640 },
    });
    expect(out.split("\n")).toEqual([
      expect.stringContaining(`.r-${ids.head}{font-family:var(--text-h1-font)`),
      `.r-${ids.head}:hover{color:var(--color-accent);}`,
      "@media (max-width:1024px){",
      `.r-${ids.head}{font-size:36px;}`,
      "}",
      "@media (max-width:640px){",
      `.r-${ids.head}{font-size:28px;}`,
      "}",
    ]);
  });
  it("uses asset URLs from options", () => {
    const b = build();
    (b.doc.nodes[b.ids.sec as string] as RuneNode).style.base = {
      backgroundAsset: { assetId: "a_abcdef" },
    };
    const out = compilePageCss(b.doc, b.pageId, { mode: "export", assetUrl: () => "/a.png" });
    expect(out).toContain('url("/a.png")');
  });
});
