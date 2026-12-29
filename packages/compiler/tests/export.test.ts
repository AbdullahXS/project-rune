import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDocument, sequentialIds, validateDocument } from "@rune/document";
import { importSvg } from "@rune/graphics";
import { createFromTemplate, TEMPLATES } from "@rune/patterns";
import { describe, expect, it } from "vitest";
import {
  type ExportFiles,
  exportPageSvg,
  exportReact,
  exportSite,
  exportTokens,
  validateExport,
} from "../src/index.ts";
import { apply, assets, HOSTILE, richDocument } from "./fixture.ts";
import { interactiveDocument } from "./interactive-fixture.ts";
import { slotDocument } from "./slots-fixture.ts";

const template = (id: string) =>
  createFromTemplate(id, {
    name: "Snapshot",
    ids: sequentialIds(),
    now: "2026-01-01T00:00:00.000Z",
  });
const text = (files: ExportFiles, name: string) => files.get(name) as string;

describe("exportSite", () => {
  it("matches the snapshot of a real template", () => {
    const { files, warnings } = exportSite(template("saas-product"), {
      baseUrl: "https://example.com",
    });
    expect(warnings).toEqual([]);
    expect([...files.keys()].sort()).toMatchSnapshot();
    expect(text(files, "index.html")).toMatchSnapshot();
    expect(text(files, "styles.css")).toMatchSnapshot();
    expect(validateExport(files)).toEqual({ ok: true, problems: [] });
  });

  it("produces valid output for every template", () => {
    for (const { id } of TEMPLATES) {
      const out = exportSite(template(id), { minify: true });
      expect(validateExport(out.files).problems, id).toEqual([]);
    }
  });

  it("handles assets, links, SEO and hostile content", () => {
    const doc = richDocument();
    expect(validateDocument(doc).ok).toBe(true);
    const { files } = exportSite(doc, { assets });
    const html = text(files, "index.html");
    const names = [...files.keys()];
    expect(names).toContain("pricing.html");
    expect(names).toContain("motion.js");
    expect(names.filter((n) => n.startsWith("assets/"))).toHaveLength(2);
    for (const name of names) expect(name).toMatch(/^[a-z0-9./-]+$/);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('href="pricing.html#plans"');
    expect(html).toContain('href="index.html">Home</a>');
    expect(html).toContain('alt="A &lt;photo&gt;" width="800" height="600" loading="lazy"');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(text(files, "styles.css")).toMatch(/src:url\("assets\/brand-[0-9a-f]+\.woff2"\)/);
    expect(files.has("sitemap.xml")).toBe(false);
    expect(text(files, "pricing.html")).not.toContain("motion.js");
    expect(validateExport(files)).toEqual({ ok: true, problems: [] });
  });

  it("warns about missing data and dangling links", () => {
    const doc = apply(richDocument(), [
      { type: "node.updateProps", params: { nodeId: "n_link00000001", props: { href: "/nope" } } },
    ]);
    const { files, warnings } = exportSite(doc);
    expect(warnings.join()).toMatch(/no file data/);
    expect(warnings.join()).toMatch(/does not match any page/);
    expect(validateExport(files).problems.map((p) => p.message)).toContain("Missing file /nope");
  });
});

describe("validateExport", () => {
  it("catches broken output", () => {
    const files: ExportFiles = new Map([
      ["index.html", '<div data-rune-id="x" onclick="a()"><img src="nope.png"></span>'],
      ["styles.css", 'a{background:url("gone.png")}'],
    ]);
    expect(validateExport(files).problems.map((p) => p.message)).toEqual([
      "Editor attributes were left in the export",
      "Unbalanced </span>",
      "Inline event handler",
      "Missing file nope.png",
      "Missing file gone.png",
    ]);
  });
});

/** Type-check generated React projects against this package's React types. */
function typecheck(projects: Record<string, ExportFiles>) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../node_modules/.cache/react-export");
  rmSync(root, { recursive: true, force: true });
  for (const [name, files] of Object.entries(projects)) {
    for (const [path, content] of files) {
      const target = join(root, name, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  }
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "es2023",
        lib: ["es2023", "dom", "dom.iterable"],
        module: "preserve",
        moduleResolution: "bundler",
        jsx: "react-jsx",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        noUnusedLocals: true,
        allowImportingTsExtensions: true,
        types: [],
      },
      include: ["*/src"],
    }),
  );
  const require = createRequire(import.meta.url);
  const tsc = join(dirname(require.resolve("typescript/package.json")), "bin/tsc");
  try {
    execFileSync(process.execPath, [tsc, "-p", root], { encoding: "utf8" });
  } catch (error) {
    throw new Error((error as { stdout: string }).stdout);
  }
}

describe("exportReact", () => {
  const rich = exportReact(richDocument(), { assets });

  it("emits pages and typed components", () => {
    const card = text(rich.files, "src/components/Card.tsx");
    expect(card).toContain("titleText?: string | undefined;");
    expect(card).toContain('{titleText ?? "Card"}');
    expect(card).toContain("!(noteHidden ?? true)");
    const page = text(rich.files, "src/pages/HomePage.tsx");
    expect(page).toContain('<Card className={"r-n_instance0002"}');
    expect(page).toContain('titleText={"Second"}');
    expect(page).toContain('ctaHref={"#/"}');
    // Hostile text only ever appears as a quoted JavaScript string.
    expect(page).toContain(`{${JSON.stringify(HOSTILE)}}`);
    expect(text(rich.files, "public/styles.css")).not.toMatch(
      /\.r-n_cardnote0001\{[^}]*display:none/,
    );
    expect(validateExport(rich.files)).toEqual({ ok: true, problems: [] });
  });

  it("type-checks", () => {
    // The component's title has a bold part, so its prop takes markup.
    const formatted = apply(richDocument(), [
      {
        type: "node.updateProps",
        params: {
          nodeId: "n_cardtitle001",
          props: { runs: [{ start: 0, end: 2, weight: 700, href: "/" }] },
        },
      },
    ]);
    typecheck({
      rich: rich.files,
      template: exportReact(template("local-business")).files,
      formatted: exportReact(formatted, { assets }).files,
      interactive: exportReact(interactiveDocument()).files,
      slots: exportReact(slotDocument()).files,
    });
  }, 120_000);
});

describe("other exports", () => {
  it("exports tokens as CSS and design tokens JSON", () => {
    const { css, json } = exportTokens(createDocument({ name: "t" }).dna);
    expect(css).toContain("--color-accent:#3D5AFE;");
    const tokens = JSON.parse(json);
    expect(tokens.color.accent.$value).toEqual({
      colorSpace: "srgb",
      components: [0.2392, 0.3529, 0.9961],
      hex: "#3d5afe",
    });
    expect(tokens.space.md.$value).toEqual({ value: 16, unit: "px" });
    expect(tokens.text.h1.$value.fontFamily).toBe("{font.display}");
  });

  it("exports an artboard as SVG and says what it skipped", () => {
    const base = richDocument();
    const page = "p_pricing00001";
    expect(exportPageSvg(base, page)).toMatchObject({ ok: false });
    const doc = apply(base, [
      { type: "page.update", params: { pageId: page, artboard: { width: 400, height: 300 } } },
      {
        type: "node.insert",
        params: {
          parentId: "n_root00000002",
          node: {
            type: "section",
            style: { base: { backgroundColor: { token: "color.accent" }, height: 200 } },
            children: [
              {
                type: "heading",
                props: { text: "A & B", level: 1 },
                style: {
                  base: { position: "absolute", left: 10, top: 20, width: 300, color: "#FFFFFF" },
                },
              },
              { type: "text", props: { text: "flows" } },
            ],
          },
        },
      },
    ]);
    const result = exportPageSvg(doc, page);
    if (!result.ok) throw new Error(result.reason);
    expect(result.svg).toContain('fill="#3D5AFE"');
    expect(result.svg).toContain("A &amp; B</tspan>");
    expect(result.warnings.join()).toMatch(/skipped/);
    expect(importSvg(result.svg).ok).toBe(true);
  });
});
