import { expect, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  waitSaved,
} from "./helpers.ts";

test("the sidebar shows the page as it looks, and its sections can be put in order", async ({
  page,
}) => {
  await createProject(page, "Panels");
  for (const p of [PATTERNS.nav, PATTERNS.hero, PATTERNS.features]) await insertSection(page, p);
  await page.getByRole("radio", { name: "Guided" }).click();
  const sections = page.getByRole("list", { name: "Sections of this page" });
  await expect(sections.getByRole("listitem")).toHaveCount(3);
  // Each picture holds the section's own words, not a drawing of a section.
  await expect(sections.getByRole("listitem").nth(1).locator("h1")).toHaveCount(1);
  const pages = page.getByRole("region", { name: "Pages" });
  await expect(pages.frameLocator("iframe").locator("h1")).toHaveCount(1);

  const tags = () =>
    canvas(page)
      .locator("body")
      .evaluate((b) => [...b.children].map((e) => e.querySelector("h1,h2")?.tagName ?? "nav"));
  expect(await tags()).toEqual(["nav", "H1", "H2"]);
  await sections.getByRole("listitem").nth(2).dragTo(sections.getByRole("listitem").nth(0));
  await expect.poll(tags).toEqual(["H2", "nav", "H1"]);

  await sections.getByRole("button", { name: "Hero", exact: true }).click();
  await expect(
    page
      .getByRole("complementary", { name: "Inspector" })
      .getByRole("heading", { name: "Hero", exact: true }),
  ).toBeVisible();
  await page.getByRole("radio", { name: "Everything" }).click();
  await expect(page.getByRole("treegrid", { name: "Layers" })).toBeVisible();
});

test("the inspector says where the element sits and jumps to a section", async ({ page }) => {
  await createProject(page, "Inspector");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  await canvas(page).locator("h1").first().click();
  const strip = page.getByRole("navigation", { name: "Sections" });
  await strip.getByRole("button", { name: "Go to Content" }).click();
  await expect(page.getByRole("region", { name: "Content" })).toBeInViewport();
  await expect(strip.getByRole("button", { name: "Go to Content" })).toHaveAttribute("data-at", "");
  await strip.getByRole("button", { name: "Go to Typography" }).click();
  await expect(page.getByRole("textbox", { name: "Size", exact: true })).toBeInViewport();

  await page.getByRole("navigation", { name: "Inside" }).getByRole("button").last().click();
  await expect(
    page
      .getByRole("complementary", { name: "Inspector" })
      .getByRole("heading", { name: "Hero copy" }),
  ).toBeVisible();
});

test("spacing, pictures and closed sections are remembered", async ({ page }) => {
  await createProject(page, "Display");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  const row = page.getByRole("treegrid", { name: "Layers" }).getByRole("row").first();
  const height = async () => (await row.boundingBox())?.height;
  expect(await height()).toBe(32);
  await page.getByRole("button", { name: "Panel display" }).click();
  await page.getByRole("menuitemradio", { name: "Compact" }).click();
  await expect.poll(height).toBe(28);
  await page.getByRole("button", { name: "Panel display" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Page pictures" }).click();
  await page.keyboard.press("Escape");
  await canvas(page).locator("h1").first().click();
  await page.getByRole("button", { name: "Arrange", exact: true }).click();
  await waitSaved(page);
  await page.reload();
  await advancedMode(page);
  await expect.poll(height).toBe(28);
  await expect(page.getByRole("region", { name: "Pages" }).locator("iframe")).toHaveCount(0);
  await canvas(page).locator("h1").first().click();
  await expect(page.getByRole("button", { name: "Arrange", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("the panels fit every window", async ({ page }) => {
  await createProject(page, "Sizes");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  await canvas(page).locator("h1").first().click();
  for (const width of [900, 1024, 1280, 1920, 2560]) {
    await page.setViewportSize({ width, height: 800 });
    for (const side of [".panel-left", ".panel-right"]) {
      const spill = await page
        .locator(side)
        .evaluate((el) =>
          [el, ...el.querySelectorAll(".tab-panel")].map((e) => e.scrollWidth - e.clientWidth),
        );
      expect(Math.max(...spill), `${side} at ${width}`).toBeLessThanOrEqual(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
