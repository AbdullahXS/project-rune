import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, redo, undo, waitSaved } from "./helpers.ts";

/** A website keeps Create behind "More panels". */
const openCreate = async (page: Page) => {
  await page.getByRole("button", { name: "More panels" }).click();
  await page.getByRole("menuitem", { name: "Create", exact: true }).click();
};

test("artwork made by rule is placed, undone in one step and opened again", async ({ page }) => {
  await createProject(page, "Create");
  await openCreate(page);
  const sheet = page.getByRole("dialog", { name: "Create" });
  await sheet.getByRole("button", { name: "Truchet" }).click();
  await expect(sheet.getByRole("group", { name: "Variations" }).getByRole("button")).toHaveCount(
    12,
  );

  // A locked setting survives shuffling.
  const across = sheet.getByRole("slider", { name: "Tiles across" });
  await across.press("ArrowRight");
  await sheet.getByRole("button", { name: "Lock Tiles across" }).click();
  await sheet.getByRole("button", { name: "Shuffle" }).click();
  await expect(across).toHaveValue("9");
  await sheet.getByRole("button", { name: "Variation 3" }).click();
  await sheet.getByRole("button", { name: "Project colours" }).click();

  await sheet.getByRole("button", { name: "Place", exact: true }).click();
  await expect(sheet).toBeHidden();
  const art = canvas(page).locator("svg path").first();
  await expect(art).toBeAttached();
  await undo(page);
  await expect(canvas(page).locator("svg path")).toHaveCount(0);
  await redo(page);
  await expect(art).toBeAttached();
  await waitSaved(page);

  // After reopening, the same settings are there and can be updated.
  await page.reload();
  await canvas(page).locator("svg").first().click();
  await page.getByRole("button", { name: "Edit in Create" }).click();
  await expect(across).toHaveValue("9");
  await sheet.getByRole("button", { name: "Update" }).click();
  await expect(sheet).toBeHidden();
});

test("a texture is painted in a worker, can be cancelled, and becomes a picture", async ({
  page,
}) => {
  await createProject(page, "Texture");
  await openCreate(page);
  const sheet = page.getByRole("dialog", { name: "Create" });
  await sheet.getByRole("button", { name: "Marble" }).click();
  await sheet.getByRole("combobox", { name: "Pixels" }).selectOption("4096");
  await sheet.getByRole("button", { name: "Place", exact: true }).click();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet.getByRole("button", { name: "Place", exact: true })).toBeVisible();

  await sheet.getByRole("combobox", { name: "Pixels" }).selectOption("1024");
  await sheet.getByRole("button", { name: "Place", exact: true }).click();
  await expect(sheet).toBeHidden({ timeout: 30_000 });
  await expect(canvas(page).locator("img")).toHaveJSProperty("naturalWidth", 1024);
});

test("artwork becomes a background, and a colour look makes a new picture", async ({ page }) => {
  await createProject(page, "Looks");
  await openCreate(page);
  const sheet = page.getByRole("dialog", { name: "Create" });
  await sheet.getByRole("button", { name: "Truchet" }).click();
  await sheet.getByRole("button", { name: "As background" }).click();
  await expect(sheet).toBeHidden();
  await expect
    .poll(() =>
      canvas(page)
        .locator("body")
        .evaluate((body) =>
          [body, ...body.querySelectorAll("*")].some((el) =>
            getComputedStyle(el).backgroundImage.startsWith("url("),
          ),
        ),
    )
    .toBe(true);

  await openCreate(page);
  await sheet.getByRole("button", { name: "Paper" }).click();
  await sheet.getByRole("combobox", { name: "Pixels" }).selectOption("1024");
  await sheet.getByRole("button", { name: "Place", exact: true }).click();
  const picture = canvas(page).locator("img");
  await expect(picture).toHaveJSProperty("naturalWidth", 1024, { timeout: 30_000 });
  const before = await picture.getAttribute("src");

  await page.getByRole("button", { name: "Find", exact: true }).first().click();
  const find = page.getByRole("dialog", { name: "Find" });
  await find.getByRole("button", { name: "Colour looks" }).click();
  await find.getByRole("button", { name: "Apply to selected picture Noir" }).click();
  await expect(find).toBeHidden({ timeout: 30_000 });
  await expect(picture).not.toHaveAttribute("src", before ?? "");
  await expect(picture).toHaveJSProperty("naturalWidth", 1024);
  await undo(page);
  await expect(picture).toHaveAttribute("src", before ?? "");
});
