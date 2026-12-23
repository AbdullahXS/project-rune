import { expect, test } from "./fixtures.ts";
import { canvas, undo } from "./helpers.ts";

test("tools: library shapes, the pen, shapes and icons, and tools that follow the kind", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByText("Graphic", { exact: true }).click();
  await page.getByRole("button", { name: "Create" }).click();
  const shapes = canvas(page).locator(".rv");

  // Buttons and dividers belong to pages and screens.
  await expect(page.getByRole("radio", { name: "Divider" })).toHaveCount(0);

  await page.getByRole("button", { name: "More shapes" }).click();
  await page.getByRole("menuitem", { name: "Star", exact: true }).click();
  await page.getByRole("radio", { name: "Star" }).press("Enter");
  await expect(shapes).toHaveCount(1);

  await page.getByRole("button", { name: "Shapes and icons" }).click();
  await page.getByRole("searchbox", { name: "Search shapes and icons" }).fill("heart");
  await page.getByRole("button", { name: "heart icon", exact: true }).click();
  await expect(shapes).toHaveCount(2);
  await undo(page);
  await expect(shapes).toHaveCount(1);

  // The pen opens the vector editor on a new, empty drawing.
  await page.keyboard.press("p");
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(shapes).toHaveCount(2);
});
