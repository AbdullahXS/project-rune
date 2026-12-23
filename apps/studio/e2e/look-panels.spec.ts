/** The editor's tool panels against docs/design/interface.md; look.spec.ts covers the main screens. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 90_000 });

test("shapes, icons and the shape editor follow the interface language", async ({ page }) => {
  await createProject(page, "Shapes");
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shapes and icons" }).click();
  await expect(page.getByRole("button", { name: "Star shape" })).toBeVisible();
  const problems = await look(page, "shapes");
  await page.getByRole("button", { name: "Star shape" }).click();
  await canvas(page).locator(".rv").dblclick();
  await expect(page.getByRole("region", { name: "Shape layers" })).toBeVisible();
  problems.push(...(await look(page, "shape-editor")));
  expect(problems.join("\n")).toBe("");
});

test("export and quality follow the interface language", async ({ page }) => {
  await createProject(page, "Export");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Export" })).toBeVisible();
  const problems = await look(page, "export");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Quality/ }).click();
  await expect(page.getByRole("complementary", { name: "Quality" })).toBeVisible();
  problems.push(...(await look(page, "quality")));
  expect(problems.join("\n")).toBe("");
});

test("the design system follows the interface language", async ({ page }) => {
  await createProject(page, "System");
  await insertSection(page, PATTERNS.hero);
  await expect(canvas(page).locator("h1")).toBeVisible();
  await page.getByRole("button", { name: "Design system" }).click();
  const drawer = page.getByRole("complementary", { name: "Design system" });
  const problems: string[] = [];
  for (const tab of await drawer.getByRole("tab").all()) {
    await tab.click();
    const name = `dna-${((await tab.textContent()) ?? "").toLowerCase().replace(/\W+/g, "-")}`;
    problems.push(...(await look(page, name, { widths: [1280, 1440, 2560] })));
  }
  expect(problems.join("\n")).toBe("");
});
