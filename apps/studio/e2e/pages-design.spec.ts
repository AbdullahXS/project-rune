import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test("pages: add, rename, duplicate, reorder by keyboard and delete", async ({ page }) => {
  await createProject(page, "Site");
  const pages = page.getByRole("region", { name: "Pages" });
  const rows = pages.getByRole("listitem");

  await pages.getByRole("button", { name: "Add page" }).click();
  await page.getByRole("menuitem", { name: /^Responsive page/ }).click();
  await expect(rows).toHaveCount(2);

  await pages
    .getByRole("button", { name: /^Page actions for/ })
    .nth(1)
    .click();
  await page.getByRole("menuitem", { name: "Rename and settings" }).click();
  const settings = page.getByRole("dialog");
  await settings.getByRole("textbox", { name: "Page name" }).fill("About us");
  await settings.getByRole("textbox", { name: "Slug" }).fill("about");
  await settings.getByRole("textbox", { name: "Search title" }).fill("About the studio");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(rows.nth(1)).toContainText("About us");
  await expect(rows.nth(1)).toContainText("/about");

  await pages.getByRole("button", { name: "Page actions for About us" }).click();
  await page.getByRole("menuitem", { name: "Duplicate page" }).click();
  await expect(rows).toHaveCount(3);

  await rows.nth(1).getByRole("button").first().press("Alt+ArrowUp");
  await expect(rows.nth(0)).toContainText("About us");

  await pages
    .getByRole("button", { name: /^Page actions for/ })
    .nth(2)
    .click();
  await page.getByRole("menuitem", { name: "Delete page" }).click();
  await expect(rows).toHaveCount(2);
  await waitSaved(page);
  await page.reload();
  await expect(rows.nth(0)).toContainText("About us");
});

test("design system: tokens, presets, brand kits across projects, and templates", async ({
  page,
}, testInfo) => {
  await createProject(page, "Brand source");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const bodyColour = () =>
    frame.locator("body").evaluate((el) => getComputedStyle(el).backgroundColor);
  const before = await bodyColour();

  await page.getByRole("button", { name: "Design system" }).click();
  const drawer = page.getByRole("complementary", { name: "Design system" });
  await drawer.getByRole("tab", { name: "Presets" }).click();
  await drawer
    .getByRole("button", { name: /^Apply palette/ })
    .nth(3)
    .click();
  await expect.poll(bodyColour).not.toBe(before);
  const branded = await bodyColour();
  await page.screenshot({ path: testInfo.outputPath("presets.png") });

  await drawer.getByRole("tab", { name: "Typography" }).click();
  await page.screenshot({ path: testInfo.outputPath("type.png") });

  await drawer.getByRole("tab", { name: "Brand kits" }).click();
  await drawer.getByRole("textbox", { name: "Brand kit name" }).fill("House style");
  await drawer.getByRole("button", { name: "Save as brand kit" }).click();
  await expect(drawer.getByRole("status")).toContainText("House style");

  // A new project from a template takes the kit.
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("From template");
  await page.locator(".template-card").nth(1).click();
  await page.screenshot({ path: testInfo.outputPath("new-project.png") });
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(frame.locator("h1").first()).toBeVisible();
  await page.getByRole("button", { name: "Design system" }).click();
  await drawer.getByRole("tab", { name: "Brand kits" }).click();
  await drawer.getByRole("button", { name: "Apply brand kit House style" }).click();
  await page.getByRole("button", { name: "Apply kit" }).click();
  await expect.poll(bodyColour).toBe(branded);

  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("searchbox", { name: "Search projects" }).fill("brand");
  await expect(page.locator(".project-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Actions for Brand source" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.locator(".project-row")).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("home.png") });
});
