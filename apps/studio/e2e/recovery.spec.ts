import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

/** Breaks the stored document the way a bad write or a foreign tool would. */
const damage = (page: Page, id: string) =>
  page.evaluate(
    (key) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("rune");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("documents", "readwrite");
          tx.objectStore("documents").put({ half: "a document" }, key);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    id,
  );

const stored = (page: Page, id: string) =>
  page.evaluate(
    (key) =>
      new Promise((resolve) => {
        const open = indexedDB.open("rune");
        open.onsuccess = () => {
          const get = open.result.transaction("documents").objectStore("documents").get(key);
          get.onsuccess = () => {
            open.result.close();
            resolve(get.result);
          };
        };
      }),
    id,
  );

test("a damaged project is restored from the last good copy without touching the original", async ({
  page,
}) => {
  await createProject(page, "Harbor");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  // Opening it again makes this the version to fall back on.
  await page.reload();
  await expect(canvas(page).getByRole("heading", { level: 1 })).toBeVisible();
  const id = page.url().split("/p/")[1] ?? "";
  await page.getByRole("button", { name: "Back to projects" }).click();
  await damage(page, id);

  await page.goto(`/#/p/${id}`);
  await page.getByRole("button", { name: /Restore copy from/ }).click();
  await expect(canvas(page).getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Harbor (restored)").first()).toBeVisible();
  expect(page.url()).not.toContain(id);
  expect(await stored(page, id)).toEqual({ half: "a document" });

  const log = await page.evaluate(() => localStorage.getItem("rune.diagnostics") ?? "");
  expect(log).toContain("open project");
  expect(log).not.toContain("Harbor");
});

test("a change made just before the page closes is there again", async ({ page }) => {
  await createProject(page, "Quick");
  await insertSection(page, PATTERNS.hero);
  const h1 = canvas(page).locator("h1").first();
  await h1.click();
  const words = page.getByRole("textbox", { name: "Text", exact: true });
  for (const text of ["First change", "Second change", "Third change"]) {
    await words.fill(text);
    await expect(h1).toHaveText(text);
    await page.reload();
    await expect(h1).toHaveText(text);
    await h1.click();
  }
  // Nothing stays behind once it is stored.
  await waitSaved(page);
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => /leftover/.test(k))))
    .toEqual([]);
});
