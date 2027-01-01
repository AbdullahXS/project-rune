import { expect, test } from "./fixtures.ts";
import {
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  sectionSignatures,
  waitSaved,
} from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  // Headless Chromium exposes showSaveFilePicker, which cannot be driven; use the app's own
  // download fallback (the code path taken by browsers without the File System Access API).
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

/** The open project as IndexedDB holds it. Deleted ones lie beside it for 30 days. */
async function storedDoc(page: import("@playwright/test").Page) {
  return page.evaluate(
    () =>
      new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
        const open = indexedDB.open("rune");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("documents").objectStore("documents").getAll();
          all.onsuccess = () =>
            resolve(all.result.find((d) => d.id === location.hash.slice("#/p/".length)));
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

test(".rune export, delete, import round-trips the project", async ({ page }, testInfo) => {
  await createProject(page, "Round trip");
  await insertSection(page, PATTERNS.nav);
  await insertSection(page, PATTERNS.hero);
  await insertSection(page, PATTERNS.faq);
  const frame = canvas(page);
  await frame.locator("h1").first().click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Round-trip headline");
  await expect(frame.locator("h1").first()).toHaveText("Round-trip headline");
  await waitSaved(page);
  const signatures = await sectionSignatures(page);
  const original = await storedDoc(page);

  // Export
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .rune" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.rune$/);
  const file = testInfo.outputPath("export.rune");
  await download.saveAs(file);

  // Delete the project
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("button", { name: "Actions for Round trip" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No projects", { exact: true })).toBeVisible();

  // Import
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
  await expect(page.locator(".project-title")).toHaveText("Round trip");
  await expect(frame.locator("body > *")).toHaveCount(3);
  expect(await sectionSignatures(page)).toEqual(signatures);
  await expect(frame.locator("h1").first()).toHaveText("Round-trip headline");

  // The stored document matches apart from the fresh project id.
  await waitSaved(page);
  const imported = await storedDoc(page);
  const strip = (d: Record<string, unknown> | undefined) => {
    const { id: _id, ...rest } = d ?? {};
    return rest;
  };
  expect(original).toBeDefined();
  expect(imported).toBeDefined();
  expect(imported?.id).not.toBe(original?.id);
  expect(strip(imported)).toEqual(strip(original));
});
