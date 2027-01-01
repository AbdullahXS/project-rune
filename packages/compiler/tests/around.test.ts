import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { afterEach, describe, expect, it } from "vitest";
import { bandsOf, freeStrip, type Rect } from "../src/editorial/around.ts";
import {
  compose,
  composeDocument,
  exportReact,
  exportSite,
  renderPage,
  type SetLine,
  setMeasurer,
  toHtml,
} from "../src/index.ts";
import { apply } from "./fixture.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params });
const add = (parentId: string, n: Record<string, unknown>) =>
  op("node.insert", { parentId, node: n });
type Style = Record<string, unknown>;
const placed = (left: number, top: number, width: number, height: number, more: Style = {}) => ({
  position: "absolute",
  left,
  top,
  width,
  height,
  ...more,
});

const SHEET = "n_sheet00001";
const TEXT = "n_text000001";
const PICTURE = "n_picture001";

/** One sheet of 800 by 600. */
function sheet(): RuneDocument {
  const doc = createDocument({
    name: "Page",
    ids: sequentialIds("b"),
    now: "2026-01-01T00:00:00.000Z",
  });
  const page = doc.pageOrder[0]!;
  return apply(doc, [
    op("page.update", { pageId: page, artboard: { width: 800, height: 600 } }),
    add(doc.pages[page]!.rootId, {
      id: SHEET,
      type: "section",
      style: { base: { position: "relative", width: 800, height: 600 } },
    }),
  ]);
}
/** Letters are 5 wide and lines 20 high, so 200 pixels hold 40 letters. */
const text = (words: string, style: Style = {}, more: Style = {}) => ({
  id: TEXT,
  type: "text",
  props: { text: words },
  style: {
    base: {
      position: "absolute",
      left: 0,
      top: 0,
      width: 200,
      fontSize: 10,
      lineHeight: 2,
      ...style,
    },
    ...more,
  },
});
const picture = (base: Style, more: Style = {}, id = PICTURE) => ({
  id,
  type: "image",
  props: {},
  style: { base: { flowAround: { distance: 0 }, ...base }, ...more },
});
/** 60 words of four letters: 8 of them, 39 letters, on a line of 200. */
const WORDS = Array.from({ length: 60 }, (_, i) => `w${String(i).padStart(3, "0")}`).join(" ");

const linesOf = (doc: RuneDocument, id = TEXT) => {
  const node = composeDocument(doc).nodes[id] as {
    props: { text: string };
    made?: { lines?: SetLine[] };
  };
  return node.made?.lines?.map((l) => ({ ...l, words: node.props.text.slice(l.start, l.end) }));
};
const rooms = (doc: RuneDocument, id = TEXT) =>
  linesOf(doc, id)?.map((l) => [l.left ?? 0, l.right ?? 0, l.above ?? 0]);
const css = (doc: RuneDocument) => String(exportSite(doc).files.get("styles.css"));
const html = (doc: RuneDocument) =>
  toHtml(renderPage(doc, doc.pageOrder[0]!, { mode: "export" }).children);
const all = (doc: RuneDocument, id = TEXT) =>
  linesOf(doc, id)
    ?.map((l) => l.words)
    .join(" ");

afterEach(() => setMeasurer(null));

describe("the room on a line", () => {
  const rect = (left: number, right: number, top = 0, bottom = 20): Rect => ({
    left,
    right,
    top,
    bottom,
  });
  const strip = (rects: Rect[], rtl = false) => freeStrip(rects, 0, 20, 200, 30, rtl);

  it("is what a picture leaves, on the wider side of it", () => {
    expect(strip([])).toEqual({ left: 0, right: 0 });
    expect(strip([rect(150, 260)])).toEqual({ left: 0, right: 50 });
    expect(strip([rect(-10, 60)])).toEqual({ left: 60, right: 0 });
    expect(strip([rect(60, 100)])).toEqual({ left: 100, right: 0 });
    expect(strip([rect(90, 130)])).toEqual({ left: 0, right: 110 });
  });
  it("is on the side where the text begins when both are equal", () => {
    expect(strip([rect(80, 120)])).toEqual({ left: 0, right: 120 });
    expect(strip([rect(80, 120)], true)).toEqual({ left: 120, right: 0 });
  });
  it("is between two pictures, or nowhere", () => {
    expect(strip([rect(140, 200), rect(0, 50)])).toEqual({ left: 50, right: 60 });
    expect(strip([rect(0, 120), rect(100, 175)])).toBeNull();
    expect(strip([rect(0, 200)])).toBeNull();
  });
  it("counts what only touches the line as beside it no more", () => {
    expect(strip([rect(0, 100, 20, 40), rect(0, 100, -20, 0)])).toEqual({ left: 0, right: 0 });
    expect(strip([rect(0, 100, 19, 40)])).toEqual({ left: 100, right: 0 });
  });
  it("is held free in bands from the first line down", () => {
    expect(bandsOf([rect(150, 200, 30, 70)], 200, 200, 30, false)).toEqual([
      { height: 30, left: 0, right: 0 },
      { height: 40, left: 0, right: 50 },
    ]);
    expect(bandsOf([rect(0, 200, 30, 70)], 50, 200, 30, false)).toEqual([
      { height: 30, left: 0, right: 0 },
      { height: 20, left: 200, right: 0 },
    ]);
  });
});

describe("text beside a picture", () => {
  const scene = (base: Style, words = WORDS, style: Style = {}) =>
    apply(sheet(), [add(SHEET, text(words, style)), add(SHEET, picture(base))]);

  it("gives way line by line and shows every word once", () => {
    const doc = scene(placed(100, 20, 100, 40));
    expect(rooms(doc)!.slice(0, 4)).toEqual([
      [0, 0, 0],
      [0, 100, 0],
      [0, 100, 0],
      [0, 0, 0],
    ]);
    expect(
      linesOf(doc)!
        .map((l) => l.words.split(" ").length)
        .slice(0, 4),
    ).toEqual([8, 4, 4, 8]);
    expect(all(doc)).toBe(WORDS);
  });
  it("keeps its distance on every side", () => {
    const doc = scene(placed(100, 40, 100, 20, { flowAround: { distance: 10 } }));
    expect(
      rooms(doc)!
        .slice(0, 5)
        .map((r) => r[1]),
    ).toEqual([0, 110, 110, 110, 0]);
  });
  it("goes on below where no room is left", () => {
    const doc = scene(placed(0, 20, 190, 50));
    expect(rooms(doc)!.slice(0, 3)).toEqual([
      [0, 0, 0],
      [0, 0, 50],
      [0, 0, 0],
    ]);
    expect(all(doc)).toBe(WORDS);
  });
  it("goes on below when the next word is too long for the place beside it", () => {
    const long = "x".repeat(25);
    const doc = scene(placed(100, 0, 100, 40), `${long} and more`);
    expect(linesOf(doc)!.map((l) => [l.words, l.above ?? 0])).toEqual([[`${long} and more`, 40]]);
  });
  it("takes the wider side of a picture in the middle", () => {
    expect(rooms(scene(placed(90, 0, 40, 20)))![0]).toEqual([0, 110, 0]);
    expect(rooms(scene(placed(70, 0, 40, 20)))![0]).toEqual([110, 0, 0]);
  });
  it("runs between two pictures", () => {
    const doc = apply(scene(placed(0, 0, 50, 40)), [
      add(SHEET, picture(placed(150, 20, 60, 40), {}, "n_picture002")),
    ]);
    expect(rooms(doc)!.slice(0, 4)).toEqual([
      [50, 0, 0],
      [50, 50, 0],
      [0, 50, 0],
      [0, 0, 0],
    ]);
  });
  it("sees the box around a turned picture", () => {
    const doc = scene(placed(100, 0, 100, 20, { transform: { rotate: 90 } }));
    // Turned about its middle at 150, 10 it is 20 wide and 100 high.
    expect(
      rooms(doc)!
        .slice(0, 4)
        .map((r) => r[1]),
    ).toEqual([60, 60, 60, 0]);
  });
  it("does not care about the order of layers, groups or the element's kind", () => {
    const behind = apply(sheet(), [
      add(SHEET, {
        id: "n_group00001",
        type: "frame",
        style: { base: placed(80, 10, 200, 100, { borderWidth: 2, borderStyle: "solid" }) },
      }),
      add("n_group00001", picture(placed(18, 8, 100, 40))),
      add(SHEET, text(WORDS)),
    ]);
    expect(rooms(behind)).toEqual(rooms(scene(placed(100, 20, 100, 40))));
    const group = apply(behind, [
      op("node.updateStyle", { nodeId: PICTURE, target: "base", unset: ["flowAround"] }),
      op("node.updateStyle", {
        nodeId: "n_group00001",
        target: "base",
        set: { flowAround: { distance: 0 } },
      }),
    ]);
    expect(
      rooms(group)!
        .slice(0, 7)
        .map((r) => r[1]),
    ).toEqual([120, 120, 120, 120, 120, 120, 0]);
  });
  it("leaves hidden pictures, 'none' and pictures elsewhere alone", () => {
    const plain = apply(sheet(), [add(SHEET, text(WORDS))]);
    for (const doc of [
      scene(placed(100, 20, 100, 40, { flowAround: "none" })),
      scene(placed(300, 20, 100, 40)),
      apply(scene(placed(100, 20, 100, 40)), [
        op("node.setHidden", { nodeId: PICTURE, hidden: true }),
      ]),
    ]) {
      expect(rooms(doc)).toBeUndefined();
      const own = (s: string) => /<p[^>]*r-n_text000001.*?<\/p>/s.exec(s)?.[0];
      expect(own(html(doc))).toBe(own(html(plain)));
    }
  });
  it("leaves a caption on its picture alone, but not a longer text", () => {
    const under = placed(-10, -10, 300, 60);
    expect(rooms(scene(under, "A caption"))).toBeUndefined();
    expect(rooms(scene(under))![0]).toEqual([0, 0, 50]);
  });
  it("leaves the words in the picture's own group alone", () => {
    const doc = apply(sheet(), [
      add(SHEET, {
        id: PICTURE,
        type: "frame",
        style: { base: placed(0, 0, 300, 300, { flowAround: { distance: 0 } }) },
      }),
      add(PICTURE, text(WORDS)),
    ]);
    expect(rooms(doc)).toBeUndefined();
  });
  it("works for a heading, and for a text as wide as its words", () => {
    const heading = apply(sheet(), [
      add(SHEET, {
        ...text(WORDS),
        type: "heading",
        props: { text: WORDS, level: 2 },
      }),
      add(SHEET, picture(placed(100, 20, 100, 40))),
    ]);
    expect(rooms(heading)![1]).toEqual([0, 100, 0]);
    const free = apply(scene(placed(50, 0, 750, 20), "one two three four"), [
      op("node.updateStyle", { nodeId: TEXT, target: "base", unset: ["width"] }),
    ]);
    // 18 letters need 90 pixels, of which the picture leaves 50.
    expect(linesOf(free)!.map((l) => l.words)).toEqual(["one two", "three four"]);
    expect(css(free)).toMatch(/\.r-n_text000001\{[^}]*width:91px/);
  });
  it("measures with the type that the text takes over from its frame", () => {
    const doc = apply(sheet(), [
      add(SHEET, {
        id: "n_group00001",
        type: "frame",
        style: { base: placed(0, 0, 400, 400, { fontSize: 20, lineHeight: 1 }) },
      }),
      add("n_group00001", {
        ...text(WORDS),
        style: { base: placed(0, 0, 200, 400) },
      }),
      add(SHEET, picture(placed(100, 20, 100, 40))),
    ]);
    // Letters are 10 wide here: 4 words on a whole line, 2 beside the picture.
    expect(
      linesOf(doc)!
        .slice(0, 4)
        .map((l) => l.words.split(" ").length),
    ).toEqual([4, 2, 2, 4]);
  });
  it("keeps to the largest width of a text, and leaves words set at the foot of a box alone", () => {
    const doc = apply(sheet(), [
      add(SHEET, text(WORDS, { width: 600, maxWidth: 200 })),
      add(SHEET, picture(placed(100, 20, 500, 40))),
    ]);
    expect(rooms(doc)!.slice(0, 2)).toEqual([
      [0, 0, 0],
      [0, 100, 0],
    ]);
    const foot = scene(placed(100, 20, 100, 40), WORDS, { height: 400, alignContent: "flex-end" });
    expect(rooms(foot)).toBeUndefined();
  });
  it("puts lines after each other in columns, each with its own room", () => {
    const doc = scene(placed(0, 0, 100, 40), WORDS, {
      width: 420,
      height: 100,
      textColumns: 2,
      columnGap: 20,
    });
    const own = rooms(doc)!;
    expect(own.slice(0, 5)).toEqual([
      [100, 0, 0],
      [100, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
    expect(own.slice(5).every(([l, r]) => !l && !r)).toBe(true);
    expect(html(doc)).toMatch(/class="r-n_text000001[^"]* rf"/);
    const free = apply(doc, [
      op("node.updateStyle", { nodeId: TEXT, target: "base", unset: ["height"] }),
    ]);
    // Ten lines: the columns end level, or as near as whole lines allow.
    expect(css(free)).toMatch(/\.r-n_text000001\{[^}]*height:100px/);
    expect(all(free)).toBe(WORDS);
  });
  it("moves the marker of a list with its first line", () => {
    const doc = scene(placed(0, 0, 100, 40), "One one\nTwo two two\nThree");
    const list = apply(doc, [op("node.updateProps", { nodeId: TEXT, props: { list: "bullet" } })]);
    const out = html(list);
    // The list has 15 pixels for its markers.
    expect(out).toContain(
      '<li class="rli" style="margin-left:calc(85px);margin-right:calc(0px)"><span class="rln">One one',
    );
    expect(out).toMatch(/<li class="rli"><span class="rln">Three/);
  });
  it("starts on the other side in text that runs from right to left", () => {
    const words = "שלום עולם ".repeat(20).trim();
    expect(rooms(scene(placed(70, 0, 60, 20), words))![0]).toEqual([130, 0, 0]);
    expect(rooms(scene(placed(70, 0, 60, 20)))![0]).toEqual([0, 130, 0]);
  });
});

describe("linked text", () => {
  const linked = (base: Style, words = WORDS) =>
    apply(sheet(), [
      add(SHEET, text(words, { height: 80 })),
      add(SHEET, { ...text("", { height: 80, left: 300 }), id: "n_text000002" }),
      op("flow.link", { fromId: TEXT, toId: "n_text000002" }),
      add(SHEET, picture(base)),
    ]);

  it("moves on to the next box what the picture leaves no room for", () => {
    const doc = linked(placed(100, 20, 100, 40));
    const { parts, overset } = compose(doc);
    expect(all(doc)!.split(" ")).toHaveLength(8 + 4 + 4 + 8);
    expect(`${all(doc)} ${all(doc, "n_text000002")}`).toBe(
      // A part ends behind the space after its last word, with and without pictures.
      WORDS.slice(0, parts.get("n_text000002")!.to).trimEnd(),
    );
    expect(overset.has("n_text000002")).toBe(true);
    const plain = compose(linked(placed(300, 300, 10, 10, { flowAround: "none" }))).parts;
    expect(WORDS.slice(0, plain.get(TEXT)!.to)).toMatch(/w\d+ $/);
  });
  it("leaves a box that is covered as a whole empty, and says when words are left over", () => {
    const doc = linked(placed(0, 0, 200, 80), WORDS.slice(0, 39 * 4 + 3));
    expect(all(doc) ?? "").toBe("");
    expect(all(doc, "n_text000002")!.split(" ")).toHaveLength(32);
    expect(compose(doc).overset.size).toBe(0);
    const both = apply(doc, [
      op("node.updateStyle", { nodeId: PICTURE, target: "base", set: { width: 700 } }),
    ]);
    expect(compose(both).overset.has("n_text000002")).toBe(true);
  });
  it("stays on the baseline grid below a picture", () => {
    const doc = apply(linked(placed(0, 10, 200, 25)), [
      op("node.updateProps", { nodeId: TEXT, props: { onGrid: true } }),
      op("page.layout", { pageId: sheet().pageOrder[0], baseline: { start: 0, step: 20 } }),
    ]);
    const above = rooms(doc)![0]![2]!;
    expect(above % 20).toBe(0);
    expect(above).toBeGreaterThan(0);
  });
});

describe("other screen sizes", () => {
  const scene = (more: Style, base: Style = placed(100, 20, 100, 40)) =>
    apply(sheet(), [add(SHEET, text(WORDS)), add(SHEET, picture(base, more))]);
  const block = (doc: RuneDocument, width: number) =>
    new RegExp(`@media \\(max-width:${width}px\\)\\{([^@]*)`).exec(css(doc))?.[1] ?? "";
  const phone = (doc: RuneDocument) => block(doc, doc.settings.breakpoints.mobile);
  const tablet = (doc: RuneDocument) => block(doc, doc.settings.breakpoints.tablet);

  it("keep the lines where nothing differs", () => {
    expect(css(scene({}))).not.toContain("display:inline;white-space:inherit");
    expect(html(scene({}))).not.toContain('class="rw"');
  });
  it("let the lines go on phones that have none", () => {
    const doc = scene({ mobile: { flowAround: "none" } });
    expect(phone(doc)).toContain(".r-n_text000001 .rln{display:inline");
    expect(tablet(doc)).not.toContain(".rln");
    expect(html(doc)).not.toContain('class="rw"');
    // Joined again the words need their spaces.
    expect(html(doc).replace(/<[^>]+>/g, "")).toContain(WORDS);
  });
  it("have no picture in the way where it is not displayed", () => {
    const doc = scene({ mobile: { display: "none" } });
    expect(phone(doc)).toContain(".r-n_text000001 .rln{display:inline");
    expect(html(doc)).not.toContain('class="rw"');
  });
  it("hold the picture's new place free where it lies elsewhere", () => {
    const doc = scene({ tablet: { left: 0, width: 60 }, mobile: { flowAround: "none" } });
    expect(html(doc).match(/class="rw"/g)).toHaveLength(4);
    expect(tablet(doc)).toContain(".r-n_text000001 .rw:nth-child(3){width:60px;height:40px;}");
    expect(phone(doc)).toContain(".r-n_text000001 .rw:nth-child(3){width:0px;height:0px;}");
  });
  it("can be the only ones with a picture in the way", () => {
    const doc = scene(
      { mobile: { flowAround: { distance: 0 } } },
      {
        ...placed(100, 20, 100, 40),
        flowAround: "none",
      },
    );
    expect(html(doc)).not.toContain("rln");
    expect(phone(doc)).toContain(".rw:nth-child(4){width:100px;height:40px;}");
  });
  it("are in the React export too", () => {
    const files = [...exportReact(scene({ mobile: { left: 0 } })).files].map(([, f]) => String(f));
    expect(files.join("\n")).toMatch(/className=\{"rw"\}/);
  });
});

it("holds a place free in a component, whose words may differ in every instance", () => {
  let doc = apply(sheet(), [
    add(SHEET, { id: "n_card000001", type: "frame", style: { base: placed(0, 0, 300, 200) } }),
    add("n_card000001", text(WORDS)),
    add("n_card000001", picture(placed(100, 0, 100, 40))),
  ]);
  doc = apply(doc, [
    op("component.create", { nodeId: "n_card000001", name: "Card", componentId: "c_card000001" }),
  ]);
  expect(css(doc)).toContain(".r-n_text000001 .rw:nth-child(2){width:100px;height:40px;}");
  expect(html(doc)).not.toContain("rln");
  expect(html(doc)).toContain('class="rw"');
});
