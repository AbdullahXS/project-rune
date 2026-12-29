import { sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  bounds,
  importSvg,
  readSvg,
  type SvgPiece,
  type SvgRun,
  vectorToSvg,
} from "../src/index.ts";

const svg = (body: string, attrs = 'viewBox="0 0 100 100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${body}</svg>`;
const read = (body: string, attrs?: string) => {
  const result = readSvg(svg(body, attrs), { ids: sequentialIds(), whole: true });
  if (!result.ok) throw new Error(result.reason);
  return result;
};
const asset = (body: string) => {
  const result = importSvg(svg(body), { ids: sequentialIds() });
  if (!result.ok) throw new Error(result.reason);
  return result;
};
const boxOf = (body: string) => {
  const { asset: a } = asset(body);
  return a.rootIds.map((id) => {
    const b = bounds(a.nodes[id] as never, a);
    return b && [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 100) / 100);
  });
};
const texts = (pieces: readonly SvgPiece[]): SvgRun[] =>
  pieces.flatMap((p) => (p.kind === "text" ? p.runs : p.kind === "group" ? texts(p.pieces) : []));
const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("text of an SVG", () => {
  it("keeps words, looks and places in the order they were written", () => {
    const { pieces } = read(
      `<text x="10" y="20" font-family="'Open Sans', Arial" font-size="12" font-weight="bold" fill="#123456">
         Hello <tspan fill="red" font-style="italic">big</tspan> world
         <tspan x="10" dy="1.5em">next</tspan></text>`,
    );
    const runs = texts(pieces);
    expect(runs.map((r) => r.text)).toEqual(["Hello ", "big", " world ", "next"]);
    expect(runs[0]).toMatchObject({ x: 10, y: 20, size: 12, weight: 700, fill: "#123456" });
    expect(runs[1]).toMatchObject({ fill: "#FF0000", italic: true });
    expect(runs[1]?.x).toBeUndefined();
    expect(runs[3]).toMatchObject({ x: 10, dy: 18 });
  });

  it("reads the font shorthand and style sheets by element, class and id", () => {
    const runs = texts(
      read(`<style>text { font: italic 700 10px "Fira Sans" } #t { font-size: 20px } text.k { fill: blue }</style>
        <text id="t" class="k">a</text><text class="k">b</text>`).pieces,
    );
    expect(runs.map((r) => [r.size, r.weight, r.italic, r.fill])).toEqual([
      [20, 700, true, "#0000FF"],
      [10, 700, true, "#0000FF"],
    ]);
    expect(runs[0]?.family).toContain("Fira Sans");
  });

  it("gives each letter its place when the file does", () => {
    const runs = texts(read('<text x="1 2 3" y="5">abcd</text>').pieces);
    expect(runs.map((r) => [r.text, r.x])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
      ["d", undefined],
    ]);
  });

  it("only lets web and mail links through", () => {
    const runs = texts(
      read(`<text><a href="https://a.example/x">ok</a><a href="javascript:alert(1)">bad</a></text>`)
        .pieces,
    );
    expect(runs.map((r) => r.href)).toEqual(["https://a.example/x", undefined]);
  });
});

describe("pictures of an SVG", () => {
  it("takes the ones in the file and never asks for others", () => {
    const { pieces, warnings } = read(
      `<image x="1" y="2" width="30" height="40" xlink:href="data:image/png;base64,${PIXEL}"/>
       <image width="5" height="5" href="https://evil.example/x.png"/>
       <image width="5" height="5" href="file:///c:/secret.png"/>`,
    );
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toMatchObject({
      kind: "picture",
      box: { x: 1, y: 2, width: 30, height: 40 },
    });
    expect(warnings).toContain("Pictures that are not in the file were removed");
  });

  it("finds a picture that fills a shape through a pattern, as design programs write it", () => {
    const { pieces } = read(
      `<rect x="10" y="10" width="40" height="40" rx="8" fill="url(#p)"/>
       <defs><pattern id="p" patternContentUnits="objectBoundingBox" width="1" height="1">
         <use xlink:href="#i" transform="scale(0.5)"/></pattern>
         <image id="i" width="2" height="2" xlink:href="data:image/png;base64,${PIXEL}"/></defs>`,
    );
    const found = pieces.flatMap((p) => (p.kind === "group" ? p.pieces : [p]));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "picture", matrix: [20, 0, 0, 20, 10, 10] });
  });
});

describe("clip paths, patterns and outlines", () => {
  it("cuts shapes that reach over the edge and leaves the others as they were", () => {
    const body = `<clipPath id="c"><rect width="50" height="50"/></clipPath>
      <g clip-path="url(#c)"><rect x="10" y="10" width="10" height="10"/><rect x="40" y="40" width="30" height="30"/><rect x="80" y="80" width="5" height="5"/></g>`;
    expect(boxOf(body)).toEqual([[10, 10, 40, 40]]);
    const { asset: a } = asset(body);
    const leaves = Object.values(a.nodes).filter((n) => n.type !== "group");
    expect(leaves.map((n) => n.type)).toEqual(["rect", "path"]);
  });

  it("takes a plain white mask for what it is and names a soft one", () => {
    const mask = (fill: string) =>
      `<mask id="m"><rect width="50" height="100" fill="${fill}"/></mask><rect width="100" height="100" mask="url(#m)"/>`;
    expect(boxOf(mask("white"))).toEqual([[0, 0, 50, 100]]);
    expect(asset(mask("#808080")).changes.dropped).toEqual(["Soft masks were dropped"]);
  });

  it("repeats a pattern inside the shape", () => {
    const { asset: a, warnings } = asset(
      `<pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10"><rect width="5" height="5" fill="red"/></pattern>
       <circle cx="25" cy="25" r="25" fill="url(#p)"/>`,
    );
    expect(warnings).toEqual([]);
    const leaves = Object.values(a.nodes).filter((n) => n.type !== "group");
    // 25 tiles; the corners outside the circle are gone, those on its edge are cut.
    expect(leaves.length).toBeGreaterThan(18);
    expect(leaves.length).toBeLessThan(26);
    expect(leaves.some((n) => n.type === "path")).toBe(true);
    expect(leaves.every((n) => n.fill === "#FF0000")).toBe(true);
  });

  it("does not hang on a pattern with millions of tiles", () => {
    const { warnings } = asset(
      `<pattern id="p" patternUnits="userSpaceOnUse" width="0.001" height="0.001"><rect width="1" height="1"/></pattern>
       <rect width="100" height="100" fill="url(#p)" stroke="red"/>`,
    );
    expect(warnings).toContain("Patterns and missing paint references were dropped");
  });

  it("keeps a gradient on an outline by drawing the outline as a shape", () => {
    const { asset: a, warnings } = asset(
      `<linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
       <rect x="20" y="20" width="60" height="60" fill="none" stroke="url(#g)" stroke-width="10"/>`,
    );
    const [only, ...rest] = Object.values(a.nodes);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ type: "path", fillGradient: { type: "linear", angle: 90 } });
    // The colours still begin and end at the shape, 5 units inside the outline's own edge.
    const stops = only?.fillGradient?.stops.map((s) => s.at) ?? [];
    expect(stops[0]).toBeCloseTo((5 / 70) * 100, 0);
    expect(stops.at(-1)).toBeCloseTo((65 / 70) * 100, 0);
    expect(warnings.join()).toMatch(/became shapes/);
  });

  it("draws arrowheads", () => {
    const { asset: a } = asset(
      `<marker id="m" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10z"/></marker>
       <path d="M10 10V60" stroke="black" stroke-width="2" fill="none" marker-end="url(#m)"/>`,
    );
    const head = Object.values(a.nodes)
      .filter((n) => n.type === "path")
      .at(-1);
    const b = bounds(head as never, a);
    expect(b?.x).toBeCloseTo(6, 3);
    expect(b?.width).toBeCloseTo(8, 3);
    expect((b?.y ?? 0) + (b?.height ?? 0)).toBeCloseTo(60, 3);
  });

  it("scales a drawing that is nested in another", () => {
    expect(
      boxOf(
        '<svg x="10" y="10" width="20" height="20" viewBox="0 0 2 2"><rect width="1" height="1"/></svg>',
      ),
    ).toEqual([[10, 10, 10, 10]]);
  });

  it("names effects it cannot keep and reads the usual shadow", () => {
    const body = `<filter id="f"><feFlood flood-opacity="0"/><feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"/><feOffset dy="4"/><feGaussianBlur stdDeviation="2"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"/><feBlend/></filter>
      <rect width="10" height="10" filter="url(#f)"/>`;
    expect(read(body).pieces[0]).toMatchObject({
      kind: "group",
      effects: { shadow: { x: 0, y: 4, blur: 4, color: "#00000040" } },
    });
    expect(asset(body).changes.dropped).toEqual(["Filter effects were dropped"]);
  });
});

describe("files as programs write them", () => {
  it("steps over a document type without reading it", () => {
    const source = `<?xml version="1.0"?>
      <!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
        <!ENTITY big "aaaaaaaaaaaaaaaaaaaa"> <!ENTITY more SYSTEM "file:///c:/secret.txt"> ]>
      ${svg('<text>&big;&more;</text><rect width="1" height="1"/>')}`;
    const result = readSvg(source, { whole: true });
    if (!result.ok) throw new Error(result.reason);
    // Entities stay the letters they are: nothing is expanded, nothing is fetched.
    expect(texts(result.pieces).map((r) => r.text)).toEqual(["&big;&more;"]);
  });

  it("reads a drawing of several megabytes", () => {
    const body = Array.from(
      { length: 4000 },
      (_, i) => `<path d="M${i} 0${"L1.123456 2.123456".repeat(40)}"/>`,
    ).join("");
    expect(body.length).toBeGreaterThan(2.5e6);
    const { asset: a } = asset(body);
    expect(Object.keys(a.nodes)).toHaveLength(4000);
  });

  it("never lets anything of the source through as markup", () => {
    const { asset: a } = asset(
      `<g id="&lt;script&gt;x&lt;/script&gt;"><rect width="1" height="1"/><rect width="2" height="1"/></g>`,
    );
    expect(vectorToSvg(a, { standalone: true })).not.toContain("<script");
  });
});
