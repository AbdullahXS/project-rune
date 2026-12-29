import { mkdirSync, readFileSync } from "node:fs";
import { openZip } from "../src/features/zip.ts";
import { openRune, picture, png, projectOf, upload, wav } from "./asset-files.ts";
import { expect, test } from "./fixtures.ts";

const SHOTS = "../../.tmp/hand-over";
mkdirSync(SHOTS, { recursive: true });

test("a job is collected in one zip with named folders and its licences", async ({ page }) => {
  test.setTimeout(120_000);
  const credit = { author: "Ana Costa", license: "CC BY 4.0" };
  const hero = picture("Loaf", png(600, 360, [200, 120, 40], [90, 40, 20]), { credit });
  const other = picture("Oven", png(400, 300, [60, 60, 70], [200, 90, 40]));
  await openRune(page, projectOf("Bakery", [hero, other]));
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Collect for hand-over" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("1 asset has no valid licence")).toBeVisible();
  // Only what was made to be seen is ticked; the rest says what it holds.
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(dialog.getByRole("checkbox", { name: /^Final files/ })).toBeChecked();
  await expect(dialog.getByText(/where photos were taken/)).toHaveCount(2);
  await dialog.getByRole("checkbox", { name: /^Project file/ }).check();
  await dialog.getByRole("checkbox", { name: /^Original pictures/ }).check();
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: /^Add (the finished film|finished files)/ }).click();
  await (await chooser).setFiles(upload("Jingle.wav", wav(), "audio/wav"));
  await expect(dialog.getByText("Jingle.wav")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/dialog.png` });
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await dialog.getByRole("button", { name: "Save zip" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Bakery hand-over.zip");
  const zip = await openZip(new Blob([readFileSync(await file.path())]), 1000);
  const names = zip.entries.map((e) => e.name);
  expect(names).toContain("Bakery/Final files/Jingle.wav");
  expect(names).toContain("Bakery/Originals/Pictures/Loaf.png");
  expect(names).toContain("Bakery/Originals/Pictures/Oven.png");
  expect(names).toContain("Bakery/Licences/Licences.csv");
  expect(names.some((n) => /^Bakery\/Project\/.+\.rune$/.test(n))).toBe(true);
  expect(names.filter((n) => n.startsWith("Bakery/Final files/")).length).toBeGreaterThan(1);
  await expect(page.getByRole("dialog", { name: "Collected" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/done.png` });
});
