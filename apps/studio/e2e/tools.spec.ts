import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("tools: library shapes, the pen, shapes and icons, and tools that follow the kind", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const shapes = canvas(page).locator(".rv");

  // Buttons and dividers belong to pages and screens.
  await expect(page.getByRole("radio", { name: "Divider" })).toHaveCount(0);

  await page.getByRole("button", { name: "More shapes" }).click();
  await page.getByRole("menuitem", { name: "Star S", exact: true }).click();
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

test("a button takes an icon, keeps it while its label is typed, and can be icon only", async ({
  page,
}) => {
  await createProject(page, "Icons");
  await insertSection(page, PATTERNS.hero);
  const button = canvas(page).locator("button, a.rb, a").filter({ hasText: "Get started" }).first();
  await button.click();
  await page.getByRole("button", { name: "Add icon" }).click();
  await page.getByRole("searchbox", { name: "Search shapes and icons" }).fill("arrow-right");
  await page.getByRole("button", { name: "arrow-right icon", exact: true }).click();
  const target = canvas(page).locator("[data-rune-id]:has(> .rb)").first();
  await expect(target.locator("svg")).toHaveCount(1);
  await page.getByRole("radio", { name: "After" }).click();

  // Typing on the canvas changes the words and keeps the icon.
  await target.dblclick();
  await page.keyboard.type("Start now");
  await page.keyboard.press("Enter");
  await expect(target).toHaveText("Start now");
  await expect(target.locator("svg")).toHaveCount(1);

  await page.getByRole("checkbox", { name: "Icon only" }).check();
  await expect(target).toHaveText("");
  await expect(target).toHaveAttribute("aria-label", "Start now");
  await page.getByRole("button", { name: "Remove icon" }).click();
  await expect(canvas(page).getByText("Start now")).toBeVisible();
});

test("a gradient is added, edited and undone in one step each", async ({ page }) => {
  await createProject(page, "Gradient");
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").first().click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const section = canvas(page).locator("section").first();
  await section.click({ position: { x: 10, y: 10 } });
  const image = () => section.evaluate((el) => getComputedStyle(el).backgroundImage);
  await page.getByRole("radio", { name: "Advanced" }).click();
  await section.click({ position: { x: 10, y: 10 } });
  const fill = page.getByRole("region", { name: "Fill", exact: true });
  if ((await fill.getByRole("listitem").count()) === 0) {
    await fill.getByRole("button", { name: "Add fill" }).click();
  }
  await fill
    .getByRole("button", { name: /^Fill: / })
    .first()
    .click();
  await page.getByRole("radio", { name: "Linear" }).click();
  await expect.poll(image).toContain("linear-gradient(");
  await page.getByRole("textbox", { name: "Gradient angle" }).fill("90");
  await expect.poll(image).toContain("linear-gradient(90deg");
  await page.getByRole("radio", { name: "Radial" }).click();
  await expect.poll(image).toContain("radial-gradient");
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Add stop" }).click();
  await expect(page.getByRole("slider", { name: "Stop 3" })).toBeVisible();
  await page.keyboard.press("Escape");
  await undo(page);
  await expect.poll(image).toContain("radial-gradient");
  await page
    .getByRole("button", { name: /^Fill: / })
    .first()
    .click();
  await expect(page.getByRole("slider", { name: "Stop 2" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Stop 3" })).toHaveCount(0);
});
