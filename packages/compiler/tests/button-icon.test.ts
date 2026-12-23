import { commit, createDocument, createId } from "@rune/document";
import { ICONS, iconAsset } from "@rune/graphics";
import { expect, it } from "vitest";
import { exportReact, exportSite, renderPage, toHtml } from "../src/index.ts";

it("renders a button icon before or after the label in every web output", () => {
  const start = createDocument({ name: "App", kind: "ui" });
  const page = start.pages[start.pageOrder[0] as string];
  const icon = iconAsset(ICONS[0]?.name as string);
  if (!page || !icon) throw new Error("setup");
  const button = (label: string, side: "start" | "end") => ({
    type: "button",
    props: { label, icon: { assetId: icon.id, side } },
    ...(label === "" && { a11y: { label: "Close" } }),
  });
  const result = commit(
    start,
    [
      { type: "asset.add", params: { asset: icon } },
      {
        type: "node.insert",
        params: {
          parentId: page.rootId,
          node: {
            type: "section",
            children: [button("Next", "end"), button("Back", "start"), button("", "start")],
          },
        },
      },
    ] as never,
    { actor: "user", ids: createId },
  );
  if (!result.ok) throw new Error(result.error.message);
  const html = toHtml(renderPage(result.doc, page.id, { mode: "export" }).children);
  expect(html).toMatch(/>Next<span class="rb rb-end" aria-hidden="true"><svg/);
  expect(html).toMatch(
    /<span class="rb rb-start" aria-hidden="true"><svg.*?<\/span>Back<\/button>/,
  );
  expect(html).toMatch(/aria-label="Close"[^>]*><span class="rb" /);
  const text = (files: ReturnType<typeof exportSite>["files"]) => [...files.values()].join("\n");
  expect(text(exportSite(result.doc).files)).toContain("rb rb-end");
  expect(text(exportReact(result.doc).files)).toContain("rb rb-end");
});
