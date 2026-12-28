import type { Operation, RuneDocument, StyleProps } from "@rune/document";
import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  directionAttr,
  exportPageSvg,
  exportSite,
  renderPage,
  toHtml,
  wordsOf,
} from "../src/index.ts";
import { apply } from "./fixture.ts";

const HEBREW = "שלום עולם 2024 (Rune)";
const TEXT = "n_words0001";

function page(props: Record<string, unknown>, style: StyleProps = {}): RuneDocument {
  const base = createDocument({ name: "T", ids: sequentialIds() });
  const pageId = base.pageOrder[0] as string;
  return apply(base, [
    { type: "page.update", params: { pageId, artboard: { width: 400, height: 300 } } },
    {
      type: "node.insert",
      params: {
        parentId: base.pages[pageId]?.rootId,
        node: {
          id: "n_section01",
          type: "section",
          children: [
            {
              id: TEXT,
              type: "text",
              props,
              style: {
                base: {
                  position: "absolute",
                  left: 10,
                  top: 20,
                  width: 300,
                  height: 100,
                  ...style,
                },
              },
            },
          ],
        },
      },
    },
  ]);
}
const onPage = (doc: RuneDocument, direction: "auto" | "ltr" | "rtl") =>
  apply(doc, [
    {
      type: "node.updateStyle",
      params: {
        nodeId: doc.pages[doc.pageOrder[0] as string]!.rootId,
        target: "base",
        set: { direction },
      },
    } as Operation,
  ]);
const rendered = (doc: RuneDocument) =>
  renderPage(doc, doc.pageOrder[0] as string, { mode: "export" });
const html = (doc: RuneDocument) => toHtml(rendered(doc).children);

describe("writing direction", () => {
  it("leaves left-to-right designs exactly as they were", () => {
    const out = html(page({ text: "Hello\nworld" }));
    expect(out).not.toContain("dir=");
    expect(rendered(page({ text: "Hello" }))).not.toHaveProperty("dir");
  });

  it("follows the first letter when nothing is set, paragraph by paragraph", () => {
    expect(html(page({ text: HEBREW }))).toMatch(/<p [^>]*dir="rtl"/);
    const mixed = html(page({ text: "مرحبا بالعالم\nHello\n123" }));
    expect(mixed).toMatch(/<p [^>]*dir="rtl"/);
    expect(mixed).toContain('<span class="rl" dir="ltr">Hello</span>');
    // Numbers alone have no direction of their own and stay with the element.
    expect(mixed).toContain('<span class="rl">123</span>');
    const later = html(page({ text: "Title\nשלום" }));
    expect(later).toContain('<span class="rl" dir="rtl">שלום</span>');
    expect(later).not.toMatch(/<p [^>]*dir=/);
  });

  it("obeys a direction set on the text or on the page", () => {
    expect(html(page({ text: HEBREW }, { direction: "ltr" }))).toMatch(/<p [^>]*dir="ltr"/);
    expect(html(page({ text: "Hello" }, { direction: "rtl" }))).toMatch(/<p [^>]*dir="rtl"/);
    const rtlPage = onPage(page({ text: "Hello" }), "rtl");
    expect(rendered(rtlPage).dir).toBe("rtl");
    // Its texts follow the page without saying so.
    expect(html(rtlPage)).not.toContain("dir=");
    expect(directionAttr(rtlPage, rtlPage.nodes[TEXT]!)).toBeUndefined();
    const automatic = onPage(page({ text: "Hello" }), "auto");
    expect(rendered(automatic).dir).toBe("ltr");
    expect(html(automatic)).toMatch(/<p [^>]*dir="ltr"/);
  });

  it("goes to the website's html element with its language", () => {
    const site = exportSite(onPage(page({ text: HEBREW }), "rtl"), {});
    expect(String(site.files.get("index.html"))).toContain('<html lang="en" dir="rtl">');
  });

  it("is kept by the words of a button or link", () => {
    const doc = page({ text: "x" });
    expect(wordsOf(doc.nodes[TEXT]!)).toBe("x");
  });

  it("places SVG text from the measured pieces, and unmeasured text from its end", () => {
    const doc = page({ text: "שלום" });
    const pageId = doc.pageOrder[0] as string;
    const measured = exportPageSvg(doc, pageId, {
      lines: { [TEXT]: [{ x: 210, y: 20, baseline: 40, text: "שלום", rtl: true, width: 50 }] },
    });
    expect(measured.ok && measured.svg).toContain(
      '<tspan x="260" y="40" direction="rtl" unicode-bidi="embed">שלום</tspan>',
    );
    const plain = exportPageSvg(doc, pageId, {});
    // The right edge of the box is where right-to-left text starts.
    expect(plain.ok && plain.svg).toMatch(/text-anchor="start"[^>]*direction="rtl"/);
    expect(plain.ok && plain.svg).toContain('<tspan x="310"');
  });
});
