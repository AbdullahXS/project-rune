import type { RuneDocument, StyleProps, TextRun } from "@rune/document";
import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  compilePageCss,
  compileStyleProps,
  exportPageSvg,
  exportReact,
  renderPage,
  toHtml,
} from "../src/index.ts";
import { apply } from "./fixture.ts";

const TEXT = "n_words0001";

/** One artboard with one text on it. */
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
const html = (doc: RuneDocument) =>
  toHtml(renderPage(doc, doc.pageOrder[0] as string, { mode: "export" }).children);
const svg = (doc: RuneDocument, options = {}) => {
  const r = exportPageSvg(doc, doc.pageOrder[0] as string, options);
  if (!r.ok) throw new Error(r.reason);
  return r.svg;
};

const runs: TextRun[] = [
  { start: 6, end: 9, weight: 700, color: "#ff0000" },
  { start: 10, end: 15, href: "https://example.com/?a=1&b=2", underline: true },
];

describe("formatted text in HTML", () => {
  it("wraps ranges in elements with a meaning", () => {
    const out = html(page({ text: "Hello big world", runs }));
    expect(out).toContain(
      '>Hello <strong style="font-weight:700;color:#ff0000;-webkit-text-fill-color:#ff0000">big</strong> <a href="https://example.com/?a=1&amp;b=2" rel="noopener noreferrer" style="text-decoration:underline">world</a></p>',
    );
  });

  it("keeps the lines a person typed, and turns them into list items on request", () => {
    expect(html(page({ text: "One\n\nTwo" }))).toContain(
      '<span class="rl">One</span><span class="rl"><br></span><span class="rl">Two</span>',
    );
    const list = html(
      page({ text: "One\nTwo", list: "number", runs: [{ start: 0, end: 7, italic: true }] }),
    );
    expect(list).toMatch(/<ol class="r-n_words0001 rt">/);
    expect(list.match(/<li class="rli"><em /g)).toHaveLength(2);
  });

  it("plain text is written exactly as before", () => {
    expect(html(page({ text: "Hello" }))).toContain(`<p class="r-${TEXT}">Hello</p>`);
  });

  it("text that looks like markup stays text, inside ranges too", () => {
    const text = '<img src=x onerror="alert(1)">';
    const out = html(page({ text, runs: [{ start: 0, end: text.length, weight: 700 }] }));
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;img src=x onerror=");
  });

  it("values that got past the schema never reach the page", () => {
    const doc = structuredClone(page({ text: "Hello big world", runs }));
    const node = doc.nodes[TEXT] as unknown as { props: { runs: unknown[] } };
    node.props.runs = [
      { start: 0, end: 5, color: 'red;}</style><script>x("', scale: "1;color:red", weight: "9" },
      { start: 6, end: 9, font: { token: "font.x);background:url(//evil" }, highlight: "url(//e)" },
      { start: -4, end: 9999, italic: true },
    ];
    const out = html(doc);
    expect(out).not.toMatch(/script|url\(|red/);
    expect(out.replace(/<[^>]+>/g, "")).toBe("Hello big world");
  });
});

describe("type settings", () => {
  it("compile to CSS", () => {
    const css = compileStyleProps({
      fontCaps: "small-caps",
      textDecoration: "underline",
      decorationStyle: "wavy",
      decorationThickness: 0.1,
      decorationOffset: 0.2,
      fontFeatures: { tabular: true, ligatures: false, sets: [1, 12] },
      paragraphSpacing: 1,
      textColumns: 2,
      lineClamp: 3,
      textStroke: { width: 2, color: "#112233" },
    });
    for (const d of [
      "font-variant-caps:small-caps",
      "text-decoration-style:wavy",
      "text-decoration-thickness:0.1em",
      "text-underline-offset:0.2em",
      'font-feature-settings:"liga" 0,"clig" 0,"tnum" 1,"ss01" 1,"ss12" 1',
      "--line-gap:1em",
      "column-count:2",
      "-webkit-line-clamp:3",
      "-webkit-text-stroke:2px #112233",
    ]) {
      expect(css).toContain(d);
    }
    expect(css.indexOf("text-decoration:underline")).toBeLessThan(
      css.indexOf("text-decoration-style:wavy"),
    );
  });

  it("a gradient fills the letters and leaves the box alone", () => {
    const css = compileStyleProps({
      backgroundColor: "#ffffff",
      backgroundGradient: {
        type: "radial",
        stops: [
          { color: "#000000", at: 0 },
          { color: "#111111", at: 100 },
        ],
      },
      textGradient: {
        type: "linear",
        angle: 90,
        stops: [
          { color: "#ff0000", at: 0 },
          { color: "#0000ff", at: 100 },
        ],
      },
    });
    expect(css).toContain(
      "background-image:linear-gradient(90deg, #ff0000 0%, #0000ff 100%), radial-gradient(circle, #000000 0%, #111111 100%)",
    );
    expect(css).toContain("background-clip:text, border-box");
    expect(css).toContain("-webkit-text-fill-color:transparent");
  });

  it("hostile values are left out", () => {
    const css = compileStyleProps({
      fontCaps: "small-caps;color:red",
      decorationStyle: "url(x)",
      decorationColor: "red",
      textStroke: { width: "1px red;", color: "#fff" },
      fontFeatures: { sets: ['1"};', 99] },
      lineClamp: "3;x",
    } as unknown as StyleProps).join(";");
    expect(css).not.toMatch(/red|url|99|x/);
  });
});

describe("formatted text in SVG", () => {
  it("draws every measured piece with its own look, highlight behind it", () => {
    const doc = page({
      text: "Hello big",
      runs: [{ start: 6, end: 9, weight: 700, highlight: "#ffff00", scale: 2 }],
    });
    const out = svg(doc, {
      boxes: { [TEXT]: { x: 10, y: 20, width: 300, height: 100 } },
      lines: {
        [TEXT]: [
          { x: 10, y: 20, baseline: 34, text: "Hello " },
          {
            x: 50,
            y: 20,
            baseline: 34,
            text: "big",
            run: 0,
            box: { x: 50, y: 21, width: 30, height: 18 },
          },
        ],
      },
    });
    expect(out).toContain('<rect x="50" y="21" width="30" height="18" fill="#FFFF00">');
    expect(out).toMatch(/<tspan x="50" y="34" font-weight="700" font-size="34">big<\/tspan>/);
  });

  it("flows the pieces when nothing was measured", () => {
    const out = svg(page({ text: "Hello big world", runs }));
    expect(out).toMatch(
      /<tspan x="10" y="[\d.]+">Hello <tspan [^>]*font-weight="700">big<\/tspan> /,
    );
  });

  it("keeps italics, underline, outline and gradient letters", () => {
    const out = svg(
      page(
        { text: "Hello" },
        {
          fontStyle: "italic",
          textDecoration: "underline",
          textStroke: { width: 2, color: "#112233" },
          textGradient: {
            type: "linear",
            stops: [
              { color: "#ff0000", at: 0 },
              { color: "#0000ff", at: 100 },
            ],
          },
        },
      ),
    );
    expect(out).toContain('font-style="italic"');
    expect(out).toContain('text-decoration="underline"');
    expect(out).toContain('stroke-width="2"');
    expect(out).toMatch(/<text [^>]*fill="url\(#d\d+\)"/);
  });
});

describe("formatted text in React", () => {
  it("is JSX, and an instance's own words keep the look of those that stayed", () => {
    let doc = page({ text: "Hello big world", runs });
    doc = apply(doc, [
      {
        type: "component.create",
        params: {
          nodeId: TEXT,
          name: "Words",
          componentId: "c_words0001",
          instanceId: "n_one00001",
        },
      },
      {
        type: "node.updateProps",
        params: {
          nodeId: "n_one00001",
          props: { overrides: { [TEXT]: { text: "Hello big day" } } },
        },
      },
    ]);
    const r = exportReact(doc);
    const component = r.files.get("src/components/Words.tsx") as string;
    expect(component).toContain("ReactNode");
    expect(component).toMatch(/\w+Text \?\? \(\n<>/);
    const use = [...r.files].find(([p]) => p.startsWith("src/pages/"))?.[1] as string;
    expect(use).toContain('<strong style={{ "fontWeight": "700"');
    expect(use).toMatch(/<a href=[\s\S]*\{"day"\}/);
  });
});

it("the stylesheet knows lines and lists", () => {
  const doc = page({ text: "a" });
  expect(compilePageCss(doc, doc.pageOrder[0] as string, { mode: "export" })).toContain(
    ".rl{display:block}",
  );
});
