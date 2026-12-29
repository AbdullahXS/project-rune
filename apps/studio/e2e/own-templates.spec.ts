import { mkdirSync, readFileSync } from "node:fs";
import { openRune, picture, png, projectOf } from "./asset-files.ts";
import { expect, type Page, test } from "./fixtures.ts";
import { canvas, createProject, waitSaved } from "./helpers.ts";

const SHOTS = "../../.tmp/own-templates";
mkdirSync(SHOTS, { recursive: true });

const save = async (page: Page, scope: string, name: string, category = "") => {
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Save as template" }).click();
  const dialog = page.getByRole("dialog", { name: "Save as template" });
  await dialog.getByRole("radio", { name: scope }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("textbox", { name: "Category" }).fill(category);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/save-${scope.toLowerCase()}.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await page
    .getByRole("dialog", { name: "Template saved" })
    .getByRole("button", { name: "Done" })
    .click();
};

test("a project and a page are saved, begun from, put in, passed on and deleted", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const hero = picture("Loaf", png(600, 360, [200, 120, 40], [90, 40, 20]));
  await openRune(page, projectOf("Bakery", [hero]));
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await save(page, "Project", "Bakery start", "Food");
  await save(page, "Page", "Loaf page", "Pages");

  // Put into another project: a page of its own with its picture.
  await createProject(page, "Other");
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByRole("dialog", { name: "Insert" }).getByRole("button", { name: "Mine" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/insert.png` });
  await page.getByRole("button", { name: "Loaf page", exact: true }).click();
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await expect
    .poll(() =>
      canvas(page)
        .locator("img")
        .evaluate((i) => (i as HTMLImageElement).naturalWidth),
    )
    .toBe(600);
  await waitSaved(page);

  // Begin with it.
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("button", { name: "Mine" }).click();
  await dialog.getByRole("button", { name: "Bakery start", exact: true }).click();
  // The large preview shows it with its pictures.
  await expect
    .poll(() =>
      page
        .frameLocator('iframe[title="Template preview"]')
        .locator("img")
        .evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth)),
    )
    .toEqual([600]);
  await page.screenshot({ path: `${SHOTS}/new-project.png` });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Second bakery");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(canvas(page).locator("img")).toHaveCount(1);

  // As a file, away, and back again.
  await page.goto("/#/assets");
  await page.getByRole("button", { name: /^Templates/ }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/shelf.png` });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Actions for Bakery start" }).click();
  await page.getByRole("menuitem", { name: "Save as file…" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Bakery start.runelib");
  const buffer = readFileSync(await file.path());
  await page.getByRole("button", { name: "Actions for Bakery start" }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: "Bakery start", exact: true })).toHaveCount(0);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open templates/ }).click();
  await (await chooser).setFiles({
    name: "Bakery start.runelib",
    mimeType: "application/zip",
    buffer,
  });
  await expect(page.getByText("Added 1 template")).toBeVisible();
  await expect(page.getByRole("button", { name: "Bakery start", exact: true })).toBeVisible();
});
