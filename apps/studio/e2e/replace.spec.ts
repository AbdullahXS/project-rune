import { readFile } from "node:fs/promises";
import { readRunePackage } from "../src/features/rune-file.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";
import { look } from "./look.ts";

test("other words on every page, one by one or all at once, and back", async ({ page }) => {
  await createProject(page, "Words");
  await insertSection(page, PATTERNS.hero);
  await insertSection(page, PATTERNS.faq);
  const heading = canvas(page).locator("h1").first();
  const words = ((await heading.textContent()) ?? "").trim();
  const first = words.split(" ")[0] as string;

  await page.keyboard.press("Control+f");
  const dialog = page.getByRole("dialog", { name: "Find and replace" });
  await dialog.getByRole("textbox", { name: "Find" }).fill(words);
  await dialog.getByRole("textbox", { name: "Replace with" }).fill("Fresh bread at seven");
  await expect(dialog.getByRole("status")).toHaveText("1 found");
  expect(await look(page, "replace", { widths: [390, 1440] })).toEqual([]);
  await dialog.getByRole("checkbox", { name: /^Replace in/ }).uncheck();
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /^Replace in/ }).check();
  await dialog.getByRole("button", { name: "Replace 1" }).click();
  await expect(dialog.getByRole("status")).toHaveText("1 replaced");
  await expect(heading).toHaveText("Fresh bread at seven");

  // A line leads to its place.
  await dialog.getByRole("textbox", { name: "Find" }).fill("fresh BREAD");
  await dialog.getByRole("button", { name: /Fresh bread/ }).click();
  await expect(dialog).toBeHidden();
  await page.keyboard.press("Control+z");
  await expect(heading).toContainText(first);
});

test("Ctrl+S saves what is still being typed, Ctrl+Shift+S saves a copy", async ({ page }) => {
  // Without the picker of the system, a file arrives as a download.
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await createProject(page, "Keys");
  await insertSection(page, PATTERNS.hero);
  await page.keyboard.press("Control+s");
  await waitSaved(page);
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+Shift+S");
  const file = await download;
  expect(file.suggestedFilename()).toBe("Keys.rune");
  const packed = await readFile(await file.path());
  const opened = await readRunePackage(new Blob([packed]));
  expect(JSON.stringify(opened)).toContain("Keys");
  // Nor does the browser take the key inside the page on the canvas.
  await canvas(page).locator("h1").first().click();
  const again = page.waitForEvent("download");
  await page.keyboard.press("Control+Shift+S");
  await again;
});
