/** What people keep when things go wrong: a full disk, unusable files, projects from older versions. */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  // Pickers can't be driven; without them the app uses plain downloads and file inputs.
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined, showOpenFilePicker: undefined });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if ((window as { diskFull?: boolean }).diskFull) {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
});

const diskFull = (page: Page, full: boolean) =>
  page.evaluate((value) => Object.assign(window, { diskFull: value }), full);

const heading = (page: Page) => canvas(page).locator("h1").first();

test("a full disk loses nothing: it is reported, can be saved elsewhere and saved again", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await createProject(page, "Full");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await heading(page).click();
  await diskFull(page, true);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Written while full");
  await expect(page.getByText("Save failed")).toBeVisible();
  await expect(heading(page)).toHaveText("Written while full");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.rune$/);

  await diskFull(page, false);
  await page.getByRole("button", { name: "Retry" }).click();
  await waitSaved(page);
  await page.reload();
  // However long the page takes to load, what is in it is asked for without patience.
  await expect(heading(page)).toBeVisible({ timeout: 60_000 });
  await expect(heading(page)).toHaveText("Written while full");
});

test("unusable files are refused with a reason and change nothing", async ({ page }) => {
  await page.goto("/");
  for (const [name, content] of [
    ["empty.rune", ""],
    ["text.rune", "just some text"],
    ["cut-off.rune", "PK\u0003\u0004\u0014"],
  ] as const) {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Import .rune" }).click();
    await (await chooser).setFiles({
      name,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(content, "latin1"),
    });
    await expect(page.getByRole("alert").filter({ hasText: name })).toBeVisible();
  }
  await expect(page.getByText("No projects", { exact: true })).toBeVisible();

  await createProject(page, "Files");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "page.png",
    mimeType: "image/png",
    buffer: Buffer.from("<html><script>document.title='run'</script></html>"),
  });
  await expect(page.getByText(/page\.png/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Insert page/ })).toHaveCount(0);
  await expect(page).not.toHaveTitle("run");
});

test("a project from an earlier version opens, can be edited and is saved", async ({ page }) => {
  const doc = JSON.parse(
    readFileSync(
      new URL(
        "../../../packages/document/tests/fixtures/project-2026-12-main.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await page.goto("/");
  await expect(page.getByText("No projects", { exact: true })).toBeVisible();
  await page.evaluate(
    (d) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("rune");
        open.onsuccess = () => {
          const tx = open.result.transaction("documents", "readwrite");
          tx.objectStore("documents").put(d, d.id);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    doc,
  );
  await page.goto(`/#/p/${doc.id}`);
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).getByText("A clear headline", { exact: false }).first()).toBeVisible();
});
