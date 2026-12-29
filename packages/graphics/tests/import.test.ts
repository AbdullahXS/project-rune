import { sequentialIds, VectorAssetSchema } from "@rune/document";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assetBounds, hitTest, iconAsset, importSvg, parseXml, vectorToSvg } from "../src/index.ts";

const run = (source: string) => importSvg(source, { ids: sequentialIds(), name: "t" });
const ok = (source: string) => {
  const result = run(source);
  if (!result.ok) throw new Error(result.reason);
  expect(VectorAssetSchema.safeParse(result.asset).success).toBe(true);
  return result;
};
const svg = (body: string, attrs = 'viewBox="0 0 100 100"') =>
  `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;

describe("importSvg hostile input", () => {
  it("removes scripts, handlers, foreignObject and external references", () => {
    const result = ok(
      svg(`
        <script>alert(1)</script>
        <rect width="10" height="10" onload="alert(2)" onclick="x()"/>
        <foreignObject><iframe src="javascript:alert(3)"/></foreignObject>
        <image href="https://evil.example/x.png" width="5" height="5"/>
        <use href="https://evil.example/s.svg#a"/>
        <a href="javascript:alert(4)"><circle r="4"/></a>
        <rect width="5" height="5" fill="url(https://evil.example/g)" style="behavior:url(x.htc)"/>
        <style>@import url(https://evil.example/c.css); rect { fill: red }</style>
      `),
    );
    const out = vectorToSvg(result.asset, { standalone: true });
    expect(out).not.toMatch(
      /script|onload|onclick|javascript|evil|foreignObject|behavior|@import/i,
    );
    expect(result.warnings.join(" ")).toMatch(/Scripts/);
    expect(result.warnings.join(" ")).toMatch(/Event handlers/);
    // What the report lists as dropped and kept is what really happened.
    expect(result.changes.dropped).toContain("Scripts were removed");
    expect(result.changes.changed.join()).not.toMatch(/removed|dropped/);
    expect(result.changes.kept).toEqual([`${Object.keys(result.asset.nodes).length} shapes`]);
  });

  it("escapes the name and title", () => {
    const result = ok(svg('<rect width="1" height="1"/>'));
    const out = vectorToSvg(result.asset, { title: `"><script>alert(1)</script>` });
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;script&gt;");
  });

  it.each([
    ['<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>', /No drawable/],
    ["<svg><!DOCTYPE svg><rect/></svg>", /Document type/],
    ["<!DOCTYPE svg [<!ENTITY a 'b'>", /Unterminated/],
    ["<html><body/></html>", /not <svg>/],
    ["<svg><rect></svg>", /Mismatched/],
    ["<svg/><svg/>", /More than one root/],
    ["<svg a=1/>", /Unquoted/],
    ["not xml", /outside the root/],
    ["", /Empty/],
    ['<svg xmlns="x"></svg>', /No drawable/],
    [`<svg>${"<g>".repeat(200)}${"</g>".repeat(200)}</svg>`, /nested too deeply/],
    [`<svg>${"<rect/>".repeat(210000)}</svg>`, /Too many elements/],
  ])("rejects %#", (source, reason) => {
    const result = run(source);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(reason);
  });

  it("enforces the size limit", () => {
    expect(importSvg(svg("<rect/>"), { maxBytes: 10 })).toMatchObject({ ok: false });
  });

  it("bounds recursive and exponential <use>", () => {
    const self = ok(svg('<g id="a"><rect width="1" height="1"/><use href="#a"/></g>'));
    expect(self.warnings.join()).toMatch(/Recursive/);
    let defs = '<rect id="l0" width="1" height="1"/>';
    for (let i = 1; i <= 8; i++)
      defs += `<g id="l${i}">${`<use href="#l${i - 1}"/>`.repeat(10)}</g>`;
    const bomb = run(svg(`<defs>${defs}</defs><use href="#l8"/>`));
    expect(bomb.ok).toBe(false);
  });

  it("never throws on arbitrary text", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(() => importSvg(`<svg>${s}</svg>`)).not.toThrow();
      }),
    );
  });
});

describe("importSvg conversion", () => {
  it("inherits, resolves styles, classes and currentColor", () => {
    const { asset } = ok(
      svg(`<style>.k{fill:rgb(0, 128, 0)}</style>
        <g fill="navy" stroke="currentColor" color="hsl(0,100%,50%)" stroke-width="2">
          <rect width="10" height="10"/><rect class="k" width="10" height="10"/>
          <circle r="3" style="fill:#abc; stroke:none"/>
        </g>`),
    );
    const leaves = Object.values(asset.nodes).filter((n) => n.type !== "group");
    expect(leaves.map((n) => n.fill)).toEqual(["#000080", "#008000", "#AABBCC"]);
    expect(leaves[0]?.stroke).toBe("#FF0000");
    expect(leaves[0]?.strokeWidth).toBe(2);
    expect(leaves[2]?.stroke).toBeUndefined();
  });

  it("maps currentColor to a token when asked", () => {
    const result = importSvg(svg('<path d="M0 0h5v5z" fill="currentColor"/>'), {
      currentColor: { token: "color.text" },
    });
    expect(result.ok && Object.values(result.asset.nodes)[0]?.fill).toEqual({
      token: "color.text",
    });
  });

  it("bakes nested transforms, including skew and arcs", () => {
    const { asset } = ok(
      svg(`<g transform="translate(10 10)"><g transform="scale(2)">
        <rect width="5" height="5"/>
        <circle cx="0" cy="0" r="5" transform="rotate(90) skewX(30)"/>
        <path d="M0 0A5 5 0 0 1 10 0" transform="matrix(1 0 0 -1 0 0)"/>
      </g></g>`),
    );
    const [rect, circle, arc] = Object.values(asset.nodes).filter((n) => n.type !== "group");
    expect(rect).toMatchObject({ type: "rect", x: 10, y: 10, width: 10, height: 10 });
    expect(circle?.type).toBe("path");
    expect(arc?.type).toBe("path");
    const bounds = assetBounds({ ...asset, rootIds: [arc?.id as string] });
    expect(bounds?.y).toBeCloseTo(10, 1);
    expect(bounds?.height).toBeCloseTo(10, 1);
  });

  it("keeps gradients, with the first stop as the solid fallback", () => {
    const result = ok(
      svg(`<defs><linearGradient id="g"><stop stop-color="gold" stop-opacity="0.5"/><stop stop-color="red"/></linearGradient></defs>
        <polygon points="0,0 10,0 10,10" fill="url(#g)"/><polyline points="0 0 5 5"/><line x2="5" y2="5" stroke="red"/>`),
    );
    expect(Object.values(result.asset.nodes)[0]).toMatchObject({
      fill: "#FFD70080",
      d: "M0 0L10 0L10 10Z",
    });
    expect(Object.values(result.asset.nodes)[0]?.fillGradient?.stops.map((s) => s.color)).toEqual([
      "#FFD70080",
      "#FF0000",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("derives a viewBox", () => {
    expect(
      ok(svg("<rect width='4' height='4'/>", 'width="40px" height="30"')).asset.viewBox,
    ).toEqual([0, 0, 40, 30]);
    expect(ok(svg("<rect x='2' y='3' width='4' height='5'/>", "")).asset.viewBox).toEqual([
      2, 3, 4, 5,
    ]);
  });

  it("round-trips its own export", () => {
    const first = ok(
      svg(
        '<rect width="10" height="10" rx="2" fill="#f00"/><path d="M0 0L5 5" stroke="#000" fill="none"/>',
      ),
    ).asset;
    const second = ok(vectorToSvg(first, { standalone: true })).asset;
    expect(Object.values(second.nodes).map(({ id, ...n }) => n)).toEqual(
      Object.values(first.nodes).map(({ id, ...n }) => n),
    );
  });

  it("parses entities and CDATA", () => {
    const root = parseXml('<a t="&lt;&#65;&#x42;"><![CDATA[<x>]]><!-- c --></a>');
    expect([root.attrs.t, root.text]).toEqual(["<AB", "<x>"]);
  });
});

describe("caps, joins and fill rule", () => {
  it("reads them with inheritance and writes them back", () => {
    const { asset, warnings } = ok(
      svg(`<g stroke="red" stroke-linecap="square" style="stroke-linejoin:bevel" fill-rule="evenodd">
        <path d="M0 0L5 5"/><path d="M0 0L5 5" stroke-linecap="round" fill-rule="nonzero"/>
      </g><rect width="2" height="2"/>`),
    );
    const leaves = Object.values(asset.nodes).filter((n) => n.type !== "group");
    expect(leaves.map((n) => [n.strokeLinecap, n.strokeLinejoin, n.fillRule])).toEqual([
      ["square", "bevel", "evenodd"],
      ["round", "bevel", "nonzero"],
      [undefined, undefined, undefined],
    ]);
    expect(warnings).toEqual([]);
    const out = vectorToSvg(asset);
    expect(out).toContain('stroke-linecap="square" stroke-linejoin="bevel" fill-rule="evenodd"');
    expect(out.slice(0, out.indexOf(">"))).not.toContain("stroke-line");
    expect(ok(vectorToSvg(asset, { standalone: true })).asset.nodes).toBeDefined();
  });

  it("defaults to round only for Rune drawings that state nothing", () => {
    const { asset } = ok(svg('<path d="M0 0L5 5" stroke="red"/>'));
    expect(vectorToSvg(asset)).not.toContain("stroke-linecap");
    expect(vectorToSvg({ ...asset, origin: "drawn" })).toContain('stroke-linecap="round"');
    const icon = iconAsset("check");
    expect(Object.values(icon.nodes)[0]).toMatchObject({ strokeLinecap: "round" });
    expect(vectorToSvg({ ...icon, origin: "imported" })).toContain('stroke-linejoin="round"');
  });

  it("hit-tests holes according to the fill rule", () => {
    const d = "M0 0H20V20H0ZM5 5H15V15H5Z";
    const hit = (rule: string) =>
      hitTest(ok(svg(`<path d="${d}" fill-rule="${rule}"/>`)).asset, { x: 10, y: 10 });
    expect(hit("evenodd")).toBeNull();
    expect(hit("nonzero")).not.toBeNull();
  });
});

describe("dashes", () => {
  const dash = (value: string, wrap = "") => {
    const r = ok(
      svg(
        `<g ${wrap}><path d="M0 0H20" stroke="#000000" stroke-width="2" stroke-dasharray="${value}"/></g>`,
      ),
    );
    return { node: Object.values(r.asset.nodes).find((n) => n.type === "path"), r };
  };
  it("keeps dash lengths, scaled with the drawing", () => {
    expect(dash("4 2").node).toMatchObject({ strokeDash: [4, 2] });
    expect(dash("4, 2px", 'transform="scale(2)"').node).toMatchObject({ strokeDash: [8, 4] });
    expect(dash("3").node).toMatchObject({ strokeDash: [3, 3] });
  });
  it("leaves out what it cannot check, and says so", () => {
    for (const bad of ["10% 5%", "-4 2", "calc(1px)", "1 2 3 4 5 6 7 8", "9999 1"]) {
      const { node, r } = dash(bad);
      expect(node).not.toHaveProperty("strokeDash");
      expect(r.warnings).toContain("Dashed strokes are drawn solid");
    }
  });
});
