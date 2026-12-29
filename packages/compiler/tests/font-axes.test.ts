import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  axisSettings,
  compileStyleProps,
  exportPageSvg,
  exportSite,
  googleAxes,
  googleFontsHref,
  usedAxes,
  weightOf,
} from "../src/index.ts";

const FRAUNCES = { family: "Fraunces", source: "google", weights: [400, 700], fallback: "serif" };
const ANTON = { family: "Anton", source: "google", weights: [400], fallback: "sans-serif" };

function design(): RuneDocument {
  const doc = structuredClone(createDocument({ name: "T", ids: sequentialIds() })) as RuneDocument;
  Object.assign(doc.dna, { font: { body: FRAUNCES, title: ANTON } });
  const page = doc.pages[doc.pageOrder[0]!]!;
  page.artboard = { width: 400, height: 300 } as typeof page.artboard;
  const root = doc.nodes[page.rootId]!;
  const box = { position: "absolute", left: "0px", top: "0px", width: "300px" };
  Object.assign(doc.nodes, {
    n_section: { ...root, id: "n_section", type: "section", parentId: root.id, props: {} },
    n_text: {
      ...root,
      id: "n_text",
      type: "text",
      parentId: "n_section",
      children: [],
      props: { text: "Soft" },
      style: {
        base: {
          ...box,
          fontFamily: { token: "font.body" },
          fontWeight: 600,
          fontAxes: { wght: 640, SOFT: 80 },
        },
      },
    },
  });
  root.children = ["n_section"];
  doc.nodes.n_section!.children = ["n_text"];
  return doc;
}

describe("axes of variable fonts", () => {
  it("asks Google only for the axes in use, and only where a family has them", () => {
    const doc = design();
    expect(googleFontsHref(doc.dna)).toContain(
      "family=Anton:wght@400&family=Fraunces:wght@400;700",
    );
    expect(usedAxes(doc)).toBe("SOFT,wght");
    expect(googleFontsHref(doc.dna, usedAxes(doc))).toContain(
      "family=Anton:wght@400&family=Fraunces:wght,SOFT@100..900,0..100",
    );
    expect(googleFontsHref(doc.dna, "slnt")).toBe(googleFontsHref(doc.dna));
    expect(googleAxes("Fraunces").map((a) => a.tag)).toEqual(["opsz", "wght", "SOFT", "WONK"]);
  });

  it("writes them into CSS, the weight as a weight", () => {
    const css = compileStyleProps({ fontWeight: 600, fontAxes: { wght: 640, wdth: 90, GRAD: -5 } });
    expect(css.lastIndexOf("font-weight:640")).toBeGreaterThan(css.indexOf("font-weight:600"));
    expect(css).toContain('font-variation-settings:"GRAD" -5,"wdth" 90');
    expect(compileStyleProps({ fontAxes: { wght: 512 } })).toContain(
      "font-variation-settings:normal",
    );
  });

  it("lets a weight chosen later count", () => {
    expect(weightOf({ fontWeight: 600, fontAxes: { wght: 640 } })).toBe(640);
    expect(weightOf({ fontWeight: 300, fontAxes: { wght: 640 } })).toBe(300);
    expect(weightOf({ fontAxes: { wght: 640 } })).toBe(640);
    expect(weightOf({ fontWeight: 300 })).toBe(300);
  });

  it("leaves out what is no axis", () => {
    const axes = { 'a";}': 1, wdth: Number.NaN, opsz: 12 };
    expect(axisSettings(axes)).toBe('"opsz" 12');
    expect(axisSettings({ wght: 300 })).toBeNull();
  });

  it("goes into a website and an SVG", () => {
    const doc = design();
    const svg = exportPageSvg(doc, doc.pageOrder[0]!);
    if (!svg.ok) throw new Error(svg.reason);
    expect(svg.svg).toContain('font-weight="640"');
    expect(svg.svg.replaceAll("&quot;", '"')).toContain('font-variation-settings:"SOFT" 80');
    const { files } = exportSite(doc, { assets: [] } as unknown as Parameters<
      typeof exportSite
    >[1]);
    const all = [...files.values()].map(String).join("\n");
    expect(all).toContain("Fraunces:wght,SOFT@100..900,0..100");
    expect(all).toContain('font-variation-settings:"SOFT" 80');
  });
});
