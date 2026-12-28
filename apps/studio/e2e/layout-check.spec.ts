import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { packRune } from "../src/features/rune-file.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

const SHOTS = "../../.tmp/layout-check";
mkdirSync(SHOTS, { recursive: true });

/** A square post with two headlines in each other's way, and layering that is on purpose. */
function poster() {
  const ids = sequentialIds();
  const doc = createDocument({ name: "Poster", kind: "graphic", ids });
  const page = doc.pages[doc.pageOrder[0]!]!;
  page.artboard = { width: 1080, height: 1080 };
  const place = (
    parentId: string,
    id: string,
    type: string,
    name: string,
    props: object,
    style: object,
  ) => ({
    type: "node.insert",
    params: {
      parentId,
      node: { id, type, name, props, style: { base: { position: "absolute", ...style } } },
    },
  });
  const text = (
    parent: string,
    id: string,
    name: string,
    words: string,
    left: number,
    top: number,
  ) => place(parent, id, "text", name, { text: words }, { left, top, width: 500, fontSize: 40 });
  const ops = [
    {
      type: "node.insert",
      params: {
        parentId: page.rootId,
        node: { id: "n_board000000", type: "section", style: { base: {} } },
      },
    },
    place(
      "n_board000000",
      "n_card000000",
      "frame",
      "Card",
      {},
      {
        left: 80,
        top: 700,
        width: 600,
        height: 240,
        backgroundColor: "#f2e9d8",
      },
    ),
    text("n_card000000", "n_shadow000000", "Shadow", "Layered", 30, 40),
    text("n_card000000", "n_front000000", "Front", "Layered", 34, 44),
    text("n_board000000", "n_one000000", "Headline", "Summer opening", 100, 200),
    text("n_board000000", "n_two000000", "Date", "Fourth of June", 120, 210),
    text("n_board000000", "n_edge000000", "Address", "Harbour street 4", 4, 500),
    text("n_board000000", "n_fine000000", "Calm", "Nothing wrong here", 100, 380),
  ] as unknown as Operation[];
  const made = commit(doc, ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}

async function openPoster(page: Page) {
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await chooser).setFiles({
    name: "Poster.rune",
    mimeType: "application/zip",
    buffer: Buffer.from(await (await packRune(poster())).arrayBuffer()),
  });
  await expect(page.locator('iframe[title="Page preview"]')).toBeVisible();
  await page.getByRole("button", { name: /^Quality/ }).click();
}

test("overlaps and the safe area are found from the real layout", async ({ page }) => {
  await openPoster(page);
  const check = page.getByRole("region", { name: "Overlap and safe area" });
  await check.getByRole("button", { name: "Check" }).click();
  const rows = check.getByRole("listitem");
  await expect(rows.filter({ hasText: "Overlapping" })).toHaveText(["OverlappingHeadline · Date"]);
  await expect(rows.filter({ hasText: "Outside the safe area" })).toHaveText([
    "Outside the safe areaAddress",
  ]);
  // The group's layered words, the text on its card and the calm line are not problems.
  await expect(rows).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/panel.png` });

  await rows.filter({ hasText: "Overlapping" }).getByRole("button").click();
  await expect(page.getByText("2 elements selected")).toBeVisible();

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByText("PNG", { exact: true }).click();
  const layout = page.getByRole("region", { name: "Layout check" });
  await expect(layout.getByText("Headline · Date")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/export.png` });
});

test("rows of a CSV are tried out, and change the project only when applied", async ({ page }) => {
  await openPoster(page);
  const headline = canvas(page).getByText("Summer opening");
  await page.getByRole("button", { name: "Try longer text" }).click();
  const dialog = page.getByRole("dialog", { name: "Longer text" });
  await expect(dialog.frameLocator('iframe[title="Preview"]').locator("body")).toContainText(
    "Summer opening Summer",
  );

  await dialog.getByRole("radio", { name: "Rows" }).click();
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Open CSV" }).click();
  const long = "A much longer headline that goes on for line after line ".repeat(3).trim();
  await (await chooser).setFiles({
    name: "rows.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`Headline\nAutumn\n${long}\n`),
  });
  await expect(dialog.getByText("Row 1 of 2")).toBeVisible();
  await expect(dialog.getByText("Everything fits")).toBeVisible();
  await dialog.getByRole("button", { name: "Check all" }).click();
  await expect(dialog.getByText("Rows that do not fit:")).toBeVisible();
  await dialog.getByRole("button", { name: "2", exact: true }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Headline" }).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/rows.png` });

  // Looking changed nothing.
  await expect(headline).toBeVisible();
  await dialog.getByRole("button", { name: "Apply row" }).click();
  await expect(canvas(page).getByText(long)).toBeVisible();
});

test("what an SVG kept and dropped is listed, and leads to it", async ({ page }) => {
  await createProject(page, "Report");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import SVG" }).click();
  await (await chooser).setFiles({
    name: "mark.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="9" height="9"/><text>Hi</text></svg>',
    ),
  });
  const report = page.getByRole("dialog", { name: "mark.svg was imported with changes" });
  await expect(report.getByRole("region", { name: "Kept" })).toContainText("1 shape");
  await expect(report.getByRole("region", { name: "Dropped" })).toContainText("Text was dropped");
  await page.screenshot({ path: `${SHOTS}/import.png` });
  await report.getByRole("button", { name: "Show 1 shape" }).click();
  await expect(report).toHaveCount(0);
});
