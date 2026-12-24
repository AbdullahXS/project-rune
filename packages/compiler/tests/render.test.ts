import { describe, expect, it } from "vitest";
import {
  compileMotion,
  compilePageCss,
  MOTION_SCRIPT,
  motionPreview,
  pageNodeIds,
  renderPage,
  toHtml,
} from "../src/index.ts";
import { apply, richDocument } from "./fixture.ts";

const doc = richDocument();
const home = doc.pageOrder[0] as string;

describe("renderPage", () => {
  const canvas = toHtml(renderPage(doc, home, { mode: "canvas" }).children);

  it("escapes all text", () => {
    expect(canvas).not.toContain("<script");
    expect(canvas).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("selects instances as one node and marks their parts", () => {
    expect(canvas).toContain('data-rune-id="n_instance0002"');
    expect(canvas).toContain('data-rune-part="n_cardtitle001"');
    expect(canvas).not.toContain('data-rune-id="n_cardtitle001"');
    expect(canvas).toContain('class="r-n_card00000001 r-n_instance0002"');
  });

  it("applies overrides through applyOverride", () => {
    expect(canvas).toContain(">Second</h2>");
    expect(canvas).toContain('href="/" data-rune-part="n_cardcta00001">Home</a>');
    expect(canvas.match(/>secret</g)).toHaveLength(1);
  });

  it("inlines vectors and shows placeholders only in the canvas", () => {
    expect(canvas).toContain('<svg viewBox="0 0 24 24"');
    expect(canvas).toContain("No image");
    const out = toHtml(renderPage(doc, home, { mode: "export" }).children);
    expect(out).not.toMatch(/data-rune|No image/);
    expect(out).toContain('class="r-n_heading00001 rm-e"');
  });
});

describe("motion", () => {
  const ids = pageNodeIds(doc, [home]);
  const { css, classes, needsScript } = compileMotion(doc, ids, { mode: "export" });

  it("moves further or less far with an effect's own strength", () => {
    const moving = (strength?: number) =>
      compileMotion(
        apply(doc, [
          {
            type: "node.updateMotion",
            params: {
              nodeId: "n_heading00001",
              motion: {
                loop: { preset: "float", ...(strength && { strength }) },
                hover: { preset: "lift", ...(strength && { strength }) },
              },
            },
          },
        ]),
        ids,
        { mode: "export" },
      ).css;
    const usual = moving();
    const strong = moving(2);
    const far = (css: string, name: string) =>
      Number(new RegExp(`@keyframes ${name}\\{50%\\{translate:0 (-?[\\d.]+)px`).exec(css)?.[1]);
    expect(far(strong, "rm-float-200")).toBe(far(usual, "rm-float") * 2);
    expect(strong).not.toContain("@keyframes rm-float{");
  });

  it("only hides content behind the script class, on screen, without reduced motion", () => {
    expect(css.startsWith("@media screen and (prefers-reduced-motion:no-preference){")).toBe(true);
    expect(css).toContain(".rm .r-n_heading00001.rm-e{animation:rm-float");
    expect(css).toContain("animation-play-state:paused");
    for (const line of css.split("\n").filter((l) => /opacity:0|paused/.test(l))) {
      expect(line).toMatch(/^(@keyframes|\.rm )/);
    }
    expect(needsScript).toBe(true);
  });

  it("staggers children instead of their container", () => {
    expect(classes.has("n_frame0000001")).toBe(false);
    expect(css).toContain("100ms backwards");
    expect(classes.has("n_text00000001") && classes.has("n_link00000001")).toBe(true);
    expect(css).toContain("animation-timeline:view()");
  });

  it("keeps the canvas free of anything needing a script", () => {
    const canvas = compilePageCss(doc, home, { mode: "canvas" });
    expect(canvas).toContain(":hover{translate:0 -4px");
    expect(canvas).not.toMatch(/\.rm |@keyframes|animation-timeline/);
    expect(compilePageCss(doc, home, { mode: "canvas", motion: false })).not.toContain("translate");
  });

  it("emits nothing at intensity none", () => {
    const still = apply(doc, [{ type: "dna.update", params: { motion: { intensity: "none" } } }]);
    expect(compileMotion(still, ids, { mode: "export" })).toMatchObject({
      css: "",
      needsScript: false,
    });
  });

  it("previews entrances once", () => {
    const preview = motionPreview(doc, ids);
    expect(preview.css).toContain("rm-rise 600ms");
    expect(preview.css).not.toContain("paused");
    expect(preview.durationMs).toBe(700);
  });

  it("keeps the script tiny and syntactically valid", () => {
    expect(new TextEncoder().encode(MOTION_SCRIPT).length).toBeLessThanOrEqual(1536);
    expect(() => new Function(MOTION_SCRIPT)).not.toThrow();
  });
});

describe("stylesheet", () => {
  it("declares uploaded fonts and lets instance placement win", () => {
    const moved = apply(doc, [
      {
        type: "node.updateStyle",
        params: { nodeId: "n_instance0002", target: "base", set: { marginTop: 40 } },
      },
    ]);
    const css = compilePageCss(moved, home, { mode: "export", assetUrl: () => "assets/f.woff2" });
    expect(css).toContain(
      '@font-face{font-family:"Brand Sans";src:url("assets/f.woff2") format("woff2");font-weight:400 700',
    );
    expect(
      css.indexOf(".r-n_card00000001{") === -1 ||
        css.indexOf(".r-n_instance0002{") > css.indexOf(".r-n_card00000001{"),
    ).toBe(true);
    // A component part that one instance reveals must not be hidden by its class.
    expect(css).not.toMatch(/\.r-n_cardnote0001\{[^}]*display:none/);
  });
});
