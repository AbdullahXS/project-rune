import { readFileSync } from "node:fs";
import { createDocument, createTable, type RuneDocument, sequentialIds } from "@rune/document";
import { afterEach, describe, expect, it } from "vitest";
import {
  type BreakPoint,
  breakGreedy,
  breakOffsets,
  breakParagraph,
  compose,
  composeDocument,
  exportSite,
  mergeRecords,
  pageNodeIds,
  readPatterns,
  renderPage,
  type SetLine,
  setHyphenator,
  setMeasurer,
  setPreviewRecord,
  toHtml,
} from "../src/index.ts";
import { apply } from "./fixture.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params });
const node = (parentId: string, n: Record<string, unknown>) =>
  op("node.insert", { parentId, node: n });
const hyphenate = readPatterns(
  readFileSync(new URL("../src/editorial/patterns/hyph-en-us.tex", import.meta.url), "utf8"),
);
const LONG =
  "The committee considered the administration of international transportation particularly important because every manufacturer distributed considerable quantities of extraordinarily complicated instruments throughout neighbouring territories without understanding responsibility. ";

/** Sheets of 400 by 300 with one section each. */
function sheets(count: number): {
  doc: RuneDocument;
  pages: string[];
  section: (i: number) => string;
} {
  let doc = createDocument({
    name: "Book",
    ids: sequentialIds("b"),
    now: "2026-01-01T00:00:00.000Z",
  });
  const pages = Array.from({ length: count }, (_, i) => `p_sheet0000${i}`);
  const first = doc.pageOrder[0]!;
  doc = apply(doc, [
    ...pages.map((id, i) =>
      op("page.add", {
        pageId: id,
        name: `Sheet ${i + 1}`,
        slug: `s${i}`,
        artboard: { width: 400, height: 300 },
      }),
    ),
    op("page.delete", { pageId: first }),
  ]);
  const section = (i: number) => `n_section00${i}`;
  doc = apply(
    doc,
    pages.map((id, i) =>
      node(doc.pages[id]!.rootId, {
        id: section(i),
        type: "section",
        style: {
          base: {
            position: "relative",
            width: "400px",
            height: "300px",
            backgroundColor: { token: "color.bg" },
          },
        },
      }),
    ),
  );
  return { doc, pages, section };
}
const box = (id: string, text: string, style: Record<string, unknown> = {}) => ({
  id,
  type: "text",
  props: { text },
  style: {
    base: {
      position: "absolute",
      left: "20px",
      top: "20px",
      width: "200px",
      height: "100px",
      fontSize: 10,
      lineHeight: 2,
      ...style,
    },
  },
});
const html = (doc: RuneDocument, page: string) =>
  toHtml(renderPage(doc, page, { mode: "export" }).children);
const words = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

afterEach(() => {
  setMeasurer(null);
  setPreviewRecord(null);
});

describe("parent pages", () => {
  it("lend their elements with the number of each page, changed where a page says so", () => {
    const { doc, pages, section } = sheets(3);
    const [a, b, parent] = pages as [string, string, string];
    const next = apply(doc, [
      node(section(2), {
        id: "n_folio00001",
        type: "text",
        props: { text: "{{page}} / {{pages}} {{Other}}" },
      }),
      node(section(2), { id: "n_logo000001", type: "text", props: { text: "Acme" } }),
      op("node.updateStyle", {
        nodeId: section(2),
        target: "base",
        set: { backgroundColor: "#ff0000" },
      }),
      op("page.layout", { pageId: parent, role: "parent" }),
      op("page.layout", { pageId: a, parent }),
      op("page.layout", { pageId: b, parent }),
      op("page.override", { pageId: b, nodeId: "n_logo000001", set: { hidden: true } }),
    ]);
    expect(words(html(next, a))).toBe("1 / 2 {{Other}} Acme");
    expect(words(html(next, b))).toBe("2 / 2 {{Other}}");
    const site = exportSite(next).files;
    expect([...site.keys()].filter((f) => f.endsWith(".html"))).toEqual(["s0.html", "s1.html"]);
    expect(String(site.get("styles.css"))).toMatch(
      new RegExp(`\\.r-${section(0)}\\{[^}]*background-color:#ff0000`),
    );
    const composed = composeDocument(next);
    expect(composeDocument(composed)).toBe(composed);
    // Editing one page leaves what is made for the other as it was, so nothing redraws.
    const later = apply(next, [
      op("node.updateStyle", { nodeId: section(1), target: "base", set: { opacity: 0.5 } }),
    ]);
    const again = composeDocument(later);
    for (const id of pageNodeIds(composed, [a])) expect(again.nodes[id]).toBe(composed.nodes[id]);
  });

  it("documents without editorial features pass through untouched", () => {
    const { doc } = sheets(1);
    expect(composeDocument(doc)).toBe(doc);
  });
});

function flow(text: string, style: Record<string, unknown> = {}, count = 2) {
  const { doc, pages, section } = sheets(count);
  const ids = pages.map((_, i) => `n_box000000${i}`);
  const next = apply(doc, [
    ...ids.map((id, i) => node(section(i), box(id, i === 0 ? text : "", style))),
    ...ids.slice(1).map((id, i) => op("flow.link", { fromId: ids[i], toId: id })),
  ]);
  return { doc: next, pages, ids };
}

describe("linked text", () => {
  it("shows every word once, in order, and says what does not fit", () => {
    const text = `${LONG.trim()}\n${LONG.trim()}`;
    const { doc, ids } = flow(text, {}, 3);
    const { parts, overset, doc: composed } = compose(doc);
    const shown = ids.map((id) => (composed.nodes[id] as { props: { text: string } }).props.text);
    expect(shown.every((s) => s.length > 0)).toBe(true);
    expect(overset.has(ids[2]!)).toBe(true);
    for (const [i, id] of ids.entries()) {
      const part = parts.get(id)!;
      expect(text.slice(part.from, part.to)).toBe(shown[i]);
      if (i > 0) expect(text.slice(parts.get(ids[i - 1]!)!.to, part.from).trim()).toBe("");
    }
    const tall = apply(doc, [
      op("node.updateStyle", { nodeId: ids[2], target: "base", set: { height: "900px" } }),
    ]);
    expect(compose(tall).overset.size).toBe(0);
  });

  it("writes its lines out, so that no output can break them elsewhere", () => {
    setHyphenator("en-us", hyphenate);
    const { doc, pages } = flow(LONG.trim(), { textAlign: "justify" });
    const out = html(doc, pages[0]!);
    expect(out.match(/class="rln/g)).toHaveLength(5);
    expect(out).toMatch(/style="word-spacing:-?[\d.]+px"/);
  });

  it("measures only the paragraph that changed", () => {
    const paragraphs = Array.from({ length: 400 }, (_, i) => `${i} ${LONG.trim()}`);
    let measured = 0;
    setMeasurer({
      advances: (_doc, _node, offsets) => {
        measured++;
        return { x: offsets.map((o) => o * 5), hyphen: 5, ascent: 9, descent: 2 };
      },
      rows: () => null,
    });
    const { doc, ids } = flow(paragraphs.slice(0, 200).join("\n"), { height: "20000px" });
    composeDocument(doc);
    const full = measured;
    const edited = paragraphs.slice(0, 200);
    edited[3] = `${edited[3]} More.`;
    const next = apply(doc, [
      op("node.updateProps", { nodeId: ids[0], props: { text: edited.join("\n") } }),
    ]);
    measured = 0;
    composeDocument(next);
    console.info(`paragraphs measured: all ${full}, after one edit ${measured}`);
    expect(full).toBeGreaterThan(150);
    expect(measured).toBe(1);
  });

  it("keeps two lines of a paragraph together at the edge of a box", () => {
    const { doc, ids } = flow(`Short.\nShort.\nShort.\nShort.\n${LONG.trim()}`);
    // Five lines fit; the fifth would be the first of a long paragraph, alone.
    expect((composeDocument(doc).nodes[ids[0]!] as { props: { text: string } }).props.text).toBe(
      "Short.\nShort.\nShort.\nShort.",
    );
  });

  it("numbers footnotes through the document and puts them in the box that calls them", () => {
    const { doc, pages, ids } = flow(
      `Start{{note: First words}} here. ${LONG}${LONG}Then{{note: Second words}} the end.`,
      {},
      3,
    );
    const composed = composeDocument(doc);
    expect(html(doc, pages[0]!)).toContain('href="#note-1"');
    expect(words(html(doc, pages[0]!))).toContain("1 First words");
    const note = composed.nodes[`${ids[0]}f`]!;
    const { top, position } = note.style.base;
    expect(position).toBe("absolute");
    expect(top).toBeGreaterThan(90);
    expect(top).toBeLessThan(120);
  });
});

describe("paragraphs", () => {
  const points = (text: string, divide: boolean): BreakPoint[] => {
    let spaces = 0;
    let spaceWidth = 0;
    const width = (o: number) =>
      [...text.slice(0, o)].reduce(
        (w, c) => w + (c === " " ? 2.5 : /[iljt.,]/.test(c) ? 2.8 : /[mw]/.test(c) ? 8 : 5.2),
        0,
      );
    return breakOffsets(text, divide ? hyphenate : null).map((p) => {
      const xEnd = width(p.end);
      const xNext = width(p.next);
      const out = { ...p, xEnd, xNext, spaces, spaceWidth };
      if (p.next > p.end) {
        spaces++;
        spaceWidth += xNext - xEnd;
      }
      return out;
    });
  };
  /** How uneven the spaces are: the mean of the squared change of a space, in spaces. */
  const uneven = (lines: SetLine[]) => {
    const all = lines.slice(0, -1).map((l) => ((l.spacing ?? 0) / 2.5) ** 2);
    return all.reduce((a, b) => a + b, 0) / all.length;
  };

  it("divides words as TeX does", () => {
    const split = (word: string) => {
      let out = "";
      const at = hyphenate(word);
      for (let i = 0; i < word.length; i++) out += (at.includes(i) ? "-" : "") + word[i];
      return out;
    };
    expect(["hyphenation", "administration", "table", "project", "iPhones"].map(split)).toEqual([
      "hy-phen-ation",
      "ad-min-is-tra-tion",
      "table",
      "project",
      "iPhones",
    ]);
  });

  it("set as a whole are far more even than line by line, in narrow columns too", () => {
    const text = LONG.repeat(6).trim();
    const report: string[] = [];
    for (const width of [150, 200, 260, 340]) {
      const setting = { width, justify: true, hyphen: 3, size: 10 };
      const simple = breakGreedy(points(text, false), setting);
      const greedy = breakGreedy(points(text, true), setting);
      const best = breakParagraph(points(text, true), setting);
      for (const line of best) expect(line.start).toBeLessThan(line.end);
      report.push(
        `${width}px: line by line ${uneven(simple).toFixed(2)}, with hyphens ${uneven(greedy).toFixed(2)}, whole paragraph ${uneven(best).toFixed(2)}`,
      );
      expect(uneven(best)).toBeLessThan(uneven(greedy));
      expect(uneven(best)).toBeLessThan(uneven(simple) / 2);
    }
    console.info(report.join("\n"));
  });

  it("covers every word, also where one is wider than the line", () => {
    const text = `a ${"x".repeat(200)} b c`;
    for (const justify of [true, false]) {
      const lines = breakParagraph(points(text, true), {
        width: 100,
        justify,
        hyphen: 3,
        size: 10,
      });
      expect(lines.map((l) => text.slice(l.start, l.end)).join(" ")).toBe(text);
    }
    expect(
      breakParagraph(points("", true), { width: 100, justify: true, hyphen: 3, size: 10 }),
    ).toHaveLength(1);
  });
});

describe("tables", () => {
  const rows = [
    ["Name", "Amount"],
    ...Array.from({ length: 12 }, (_, i) => [`Row ${i + 1}`, `${i}`]),
  ];
  function tables() {
    const { doc, pages, section } = sheets(3);
    const frame = (id: string) => ({
      id,
      type: "frame",
      style: {
        base: {
          position: "absolute",
          left: "0px",
          top: "0px",
          width: "300px",
          height: "200px",
          fontSize: 10,
          lineHeight: 2,
        },
      },
    });
    const ids = ["n_table00000", "n_table00001", "n_table00002"];
    const next = apply(doc, [
      ...ids.map((id, i) => node(section(i), frame(id))),
      op("table.set", {
        nodeId: ids[0],
        table: { ...createTable(rows, doc.dna), caption: "Sales" },
      }),
      op("flow.link", { fromId: ids[0], toId: ids[1] }),
      op("flow.link", { fromId: ids[1], toId: ids[2] }),
    ]);
    return { doc: next, pages };
  }

  it("go on over pages with their header, as proper table markup", () => {
    const { doc, pages } = tables();
    const all = pages.map((p) => html(doc, p));
    for (const out of all)
      expect(out).toMatch(/<table[^>]*aria-label="Sales".*<thead.*scope="col"/s);
    const body = all.map((out) => words(out.slice(out.indexOf("<tbody"))));
    expect(body.join(" ")).toBe(rows.slice(1).flat().join(" "));
    expect(compose(doc).overset.size).toBe(0);
  });

  it("share the rules of cells that look alike", () => {
    const { doc } = tables();
    const css = String(exportSite(doc).files.get("styles.css"));
    expect(css.match(/\.r-n_table00000t-\d+\{/g)!.length).toBeLessThan(6);
  });
});

describe("records", () => {
  it("fill texts and links safely, and make a page for each", () => {
    const { doc, pages, section } = sheets(1);
    const next = apply(doc, [
      node(section(0), box("n_name000001", "Dear {{ name }}, page {{page}}")),
      node(section(0), {
        id: "n_link000001",
        type: "link",
        props: { text: "{{Name}}", href: "https://example.com/?q={{Name}}" },
      }),
      op("data.set", { data: { name: "x", columns: ["Name"], rows: [["Ada <b>"], ["Grace"]] } }),
    ]);
    expect(html(next, pages[0]!)).toContain("Dear {{ name }}, page 1");
    setPreviewRecord(1);
    expect(html(next, pages[0]!)).toContain("Dear Grace");
    setPreviewRecord(null);
    const merged = mergeRecords(next, [0, 1]);
    expect(merged.pageOrder).toHaveLength(2);
    const out = merged.pageOrder.map((id) => html(merged, id));
    expect(out[0]).toContain("Dear Ada &lt;b&gt;, page 1");
    expect(out[0]).toContain("?q=Ada%20%3Cb%3E");
    expect(out[1]).toContain("Dear Grace, page 1");
  });
});

it("lists texts by their style with page numbers and links that lead there", () => {
  const { doc, pages, section } = sheets(2);
  const style = Object.keys(doc.dna.text)[0]!;
  const next = apply(doc, [
    node(
      section(1),
      box("n_later00001", "Later", { textStyle: { token: `text.${style}` }, top: "200px" }),
    ),
    node(section(1), box("n_early00001", "Early", { textStyle: { token: `text.${style}` } })),
    node(section(0), {
      id: "n_contents01",
      type: "frame",
      props: { contents: { levels: [{ style: { token: `text.${style}` } }] } },
    }),
  ]);
  const site = exportSite(next).files;
  const page = String(site.get("s0.html"));
  expect(words(page.slice(page.indexOf("<nav")))).toBe("Early 2 Later 2");
  expect(page).toContain('href="s1.html#at-n_early00001"');
  expect(String(site.get("s1.html"))).toContain('id="at-n_early00001"');
  expect(pages).toHaveLength(2);
});

it("puts first lines on the baseline grid", () => {
  const { doc, pages, section } = sheets(1);
  const next = apply(doc, [
    node(section(0), box("n_grid000001", "One\nTwo", { lineHeight: 1.3 })),
    op("node.updateProps", { nodeId: "n_grid000001", props: { onGrid: true } }),
    op("page.layout", { pageId: pages[0], baseline: { start: 10, step: 12 } }),
  ]);
  const base = composeDocument(next).nodes.n_grid000001!.style.base;
  const line = base.lineHeight! * 10;
  expect(line % 12).toBeCloseTo(0);
  const baseline = 20 + (base.paddingTop as number) + line / 2 + (9 - 2) / 2;
  expect((baseline - 10) % 12).toBeCloseTo(0, 1);
});

it("keeps variables, overlays and parent pages working together", () => {
  const { doc, pages, section } = sheets(3);
  const [parent, page, dialog] = pages as [string, string, string];
  const next = apply(doc, [
    op("variable.add", { id: "y_greeting01", name: "Greeting", value: "Hello there" }),
    op("page.setOverlay", { pageId: dialog, overlay: { position: "centre" } }),
    node(section(0), {
      ...box("n_bound00001", LONG),
      bind: { text: "y_greeting01" },
      interactions: { click: [{ actions: [{ do: "open", pageId: dialog }] }] },
    }),
    op("node.updateProps", { nodeId: "n_bound00001", props: { hyphenate: true } }),
    op("page.layout", { pageId: parent, role: "parent" }),
    op("page.layout", { pageId: page, parent }),
  ]);
  // A picture shows the first value, not the words or the set lines it replaces.
  const still = toHtml(renderPage(next, page, { mode: "canvas" }).children);
  expect(still).toContain("Hello there");
  expect(still).not.toContain("committee");
  // The site has the one ordinary page, with the overlay its parent opens.
  const { files } = exportSite(next);
  expect([...files.keys()].filter((name) => name.endsWith(".html"))).toEqual(["s1.html"]);
  expect(String(files.get("s1.html"))).toContain(`id="ov-${dialog}"`);
  // A page is one or the other.
  expect(() =>
    apply(next, [op("page.setOverlay", { pageId: parent, overlay: { position: "centre" } })]),
  ).toThrow();
  expect(() => apply(next, [op("page.layout", { pageId: page, role: "parent" })])).toThrow();
});

describe("right to left", () => {
  const long = "שלום עולם ".repeat(60).trim();
  const shown = (html: string) => html.match(/<p [^>]*dir="rtl"/g)?.length ?? 0;

  it("carries the direction of a paragraph into the next linked box", () => {
    // The second box begins in the middle of a paragraph that opens with a Latin word.
    const { doc, pages } = flow(`שלום ${"Rune ".repeat(80).trim()}`);
    expect(shown(html(doc, pages[0]!))).toBe(1);
    expect(shown(html(doc, pages[1]!))).toBe(1);
  });

  it("leaves the next linked box to the direction of its page", () => {
    // Arabic that begins with a Latin word, on a page that is set to right to left.
    const { doc, pages } = flow(`Rune ${long}`);
    const next = apply(
      doc,
      pages.map((id) =>
        op("node.updateStyle", {
          nodeId: doc.pages[id]!.rootId,
          target: "base",
          set: { direction: "rtl" },
        }),
      ),
    );
    for (const id of pages) expect(html(next, id)).not.toMatch(/<p [^>]*dir=/);
  });

  it("sets footnotes in their own direction", () => {
    const { doc, pages } = flow(`${long}{{note: הערה ראשונה}}`, { height: "600px" }, 1);
    expect(html(doc, pages[0]!)).toContain("הערה ראשונה");
    expect(shown(html(doc, pages[0]!))).toBe(2);
  });

  it("mirrors a table whose frame says so", () => {
    const { doc, pages, section } = sheets(1);
    const next = apply(doc, [
      node(section(0), { id: "n_table00000", type: "frame" }),
      op("table.set", { nodeId: "n_table00000", table: createTable([["שם", "Rune"]], doc.dna) }),
      op("node.updateStyle", {
        nodeId: "n_table00000",
        target: "base",
        set: { direction: "rtl" },
      }),
    ]);
    const out = html(next, pages[0]!);
    expect(out).toMatch(/<div [^>]*dir="rtl"[^>]*>.*<table/s);
    // A cell of Latin words follows the table, without a direction of its own.
    expect(out).not.toContain('dir="ltr"');
  });
});
