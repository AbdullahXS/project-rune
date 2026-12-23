import { describe, expect, it } from "vitest";
import {
  compileMotion,
  exportReact,
  exportSite,
  pageNodeIds,
  renderPage,
  toHtml,
  validateExport,
} from "../src/index.ts";
import { apply, assets, richDocument } from "./fixture.ts";

const doc = richDocument();
const home = doc.pageOrder[0] as string;

describe("anchors", () => {
  it("emits ids for page nodes only, in canvas and export", () => {
    for (const mode of ["canvas", "export"] as const) {
      const html = toHtml(renderPage(doc, home, { mode }).children);
      expect(html.match(/ id="[^"]*"/g)).toEqual([' id="plans"', ' id="second"']);
    }
    const site = exportSite(doc, { assets });
    expect(site.files.get("index.html")).not.toContain('id="inner"');
  });

  it("passes instance anchors into React components and keeps routes apart", () => {
    const linked = apply(doc, [
      { type: "node.updateProps", params: { nodeId: "n_link00000001", props: { href: "#plans" } } },
    ]);
    const { files } = exportReact(linked, { assets });
    const page = files.get("src/pages/HomePage.tsx") as string;
    expect(page).toContain('id={"second"}');
    expect(page).toContain('href={"#plans"}');
    expect(files.get("src/components/Card.tsx")).toContain("id={id}");
    expect(files.get("src/components/Card.tsx")).not.toContain('"inner"');
    const app = files.get("src/App.tsx") as string;
    expect(app).toContain('anchors: ["plans","second"]');
    expect(validateExport(files).ok).toBe(true);
  });

  it("keeps the anchor on links to another page", () => {
    const { files } = exportReact(doc, { assets });
    expect(files.get("src/pages/HomePage.tsx")).toContain('href={"#/pricing#plans"}');
  });
});

describe("unused components", () => {
  it("still get their CSS in the React export", () => {
    const unused = apply(doc, [
      { type: "node.delete", params: { nodeId: "n_instance0001" } },
      { type: "node.delete", params: { nodeId: "n_instance0002" } },
    ]);
    const { files } = exportReact(unused, { assets });
    expect(files.has("src/components/Card.tsx")).toBe(true);
    expect(files.get("public/styles.css")).toContain(".rv{");
    const rule = apply(unused, [
      {
        type: "node.updateStyle",
        params: { nodeId: "n_cardtitle001", target: "base", set: { marginTop: 3 } },
      },
    ]);
    expect(exportReact(rule, { assets }).files.get("public/styles.css")).toContain(
      ".r-n_cardtitle001{",
    );
  });
});

describe("entrance with scroll", () => {
  const both = apply(doc, [
    {
      type: "node.updateMotion",
      params: {
        nodeId: "n_heading00001",
        motion: {
          entrance: { preset: "rise" },
          loop: { preset: "float" },
          scroll: { preset: "parallax", intensity: 1 },
        },
      },
    },
  ]);
  const { css } = compileMotion(both, pageNodeIds(both, [home]), { mode: "export" });

  it("adds the scroll effect on top and never pauses it", () => {
    expect(css).toContain(
      ".rm .r-n_heading00001.rm-e{animation:rm-float 4000ms ease-in-out infinite, rm-rise",
    );
    expect(css).toContain("animation-composition:replace, replace, add;");
    expect(css).toContain("animation-play-state:paused, paused, running;");
    expect(css).toContain("animation-timeline:auto, auto, view();");
    // Un-pausing must come after the rules that pause, or it would never apply.
    expect(css.lastIndexOf(".r-n_heading00001.rm-in{")).toBeGreaterThan(
      css.lastIndexOf("animation-play-state:paused, paused, running"),
    );
  });
});
