import { commit, createDocument, createId, type VectorAsset } from "@rune/document";
import { createShape, SHAPES } from "@rune/graphics";
import { expect, it } from "vitest";
import { exportPageSvg, exportReact, exportSite, renderPage, toHtml } from "../src/index.ts";

it("draws vector gradients with ids that are unique for every copy", () => {
  const start = createDocument({ name: "Art", kind: "website" });
  const page = start.pages[start.pageOrder[0] as string];
  const shape = createShape(SHAPES[0]?.id as string);
  if (!page || !shape) throw new Error("setup");
  const asset: VectorAsset = structuredClone(shape);
  for (const node of Object.values(asset.nodes)) {
    node.fillGradient = {
      type: "linear",
      stops: [
        { color: { token: "color.accent" }, at: 0 },
        { color: "#000000", at: 100 },
      ],
    };
  }
  const drawing = { type: "vector", props: { assetId: asset.id } };
  const result = commit(
    start,
    [
      { type: "page.update", params: { pageId: page.id, artboard: { width: 400, height: 300 } } },
      { type: "asset.add", params: { asset } },
      {
        type: "node.insert",
        params: {
          parentId: page.rootId,
          node: { type: "section", children: [drawing, drawing] },
        },
      },
    ] as never,
    { actor: "user", ids: createId },
  );
  if (!result.ok) throw new Error(result.error.message);
  const html = toHtml(renderPage(result.doc, page.id, { mode: "export" }).children);
  const ids = [...html.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
  for (const id of ids) expect(html).toContain(`fill="url(#${id})"`);
  expect(html).toContain("stop-color:var(--color-accent)");

  const site = [...exportSite(result.doc).files.values()].join("\n");
  expect(site).toContain("<linearGradient");
  const react = [...exportReact(result.doc).files.values()].join("\n");
  expect(react).toContain('import { useId } from "react";');
  expect(react).toMatch(/fill=\{`url\(#rg-[\w-]+-\$\{uid\}\)`\}/);

  const box = { x: 0, y: 0, width: 100, height: 100 };
  const [section] = Object.values(result.doc.nodes).filter((n) => n.type === "section");
  const [a, b] = section?.children ?? [];
  const svg = exportPageSvg(result.doc, page.id, {
    boxes: { [section?.id as string]: box, [a as string]: box, [b as string]: box },
  });
  if (!svg.ok) throw new Error("svg");
  expect(new Set(svg.svg.match(/id="rg-[^"]+"/g)).size).toBe(2);
});
