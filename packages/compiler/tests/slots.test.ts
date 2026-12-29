import { slotContents, slotsOf } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  compileStylesheet,
  exportPageSvg,
  exportReact,
  exportSite,
  inheritedDirection,
  renderNode,
  toHtml,
} from "../src/index.ts";
import { apply } from "./fixture.ts";
import { slotDocument } from "./slots-fixture.ts";

const doc = slotDocument();
const html = (id: string, mode: "canvas" | "export" = "export") => {
  const el = renderNode(doc, id, { mode });
  return el ? toHtml(el) : "";
};
const said = (id: string) => [...html(id).matchAll(/>([^<>]+)</g)].map((m) => m[1]);

describe("slots", () => {
  it("are the frames that a property names", () => {
    expect(slotsOf(doc, "c_card00001")).toEqual([{ id: "n_slot00001", name: "Content" }]);
    expect(slotsOf(doc, "c_tag000001")).toEqual([]);
    const filled = doc.nodes.n_filled001;
    expect(filled && [...slotContents(doc, filled)]).toEqual([
      ["n_slot00001", ["n_mine00001", "n_minego001"]],
    ]);
  });
  it("show what the instance puts there, and otherwise the component's own content", () => {
    expect(said("n_plain0001")).toEqual(["Title", "Usual", "Usual button"]);
    expect(said("n_filled001")).toEqual(["Title", "Mine", "Mine too"]);
    expect(said("n_tagged001")).toEqual(["Title", "New"]);
  });
  it("let the outer component change what it put there", () => {
    expect(said("n_panelone1")).toEqual(["Title", "Panel words", "Panel button"]);
    expect(said("n_paneltwo1")).toEqual(["Title", "Other words", "Panel button"]);
    expect(html("n_paneltwo1")).toContain('<a class="r-n_ingo00001" href="/"');
  });
  it("hold elements of the page, which can be selected on the canvas", () => {
    const drawn = html("n_filled001", "canvas");
    expect(drawn).toContain('data-rune-id="n_mine00001"');
    expect(drawn).toContain('data-rune-part="n_slot00001"');
  });
  it("hand down the direction they have in the component", () => {
    const mine = doc.nodes.n_mine00001;
    expect(mine && inheritedDirection(doc, mine)).toBe("rtl");
  });
  it("bring their styles along", () => {
    const css = compileStylesheet(doc, doc.pageOrder, { mode: "export" });
    for (const id of ["n_mine00001", "n_minego001", "n_inwords01"]) {
      expect(css).toContain(`r-${id}`);
    }
  });
  it("are properties of a React component", () => {
    const { files } = exportReact(doc);
    const card = files.get("src/components/Card.tsx") as string;
    expect(card).toContain("bodySlot?: ReactNode | undefined;");
    expect(card).toContain("{bodySlot ?? (");
    const page = files.get("src/pages/HomePage.tsx") as string;
    expect(page.match(/bodySlot=\{\(/g)).toHaveLength(2);
    // Inside another component they take part in its own properties.
    const panel = files.get("src/components/Panel.tsx") as string;
    expect(panel).toMatch(/bodySlot=\{\([\s\S]*\{textText \?\? "Panel words"\}/);
    expect(page).toContain('textText={"Other words"}');
  });
});
