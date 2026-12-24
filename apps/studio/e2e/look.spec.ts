import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 120_000 });

test("projects home and the new project dialog follow the interface language", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: /new project/i }).first();
  await expect(button).toBeVisible();
  const problems = await look(page, "home-empty", { fills: "main" });
  await button.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  problems.push(...(await look(page, "new-project")));
  expect(problems.join("\n")).toBe("");
});

test("projects home with projects follows the interface language", async ({ page }) => {
  await createProject(page, "First");
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page.getByText("First").first()).toBeVisible();
  expect((await look(page, "home", { fills: "main" })).join("\n")).toBe("");
});

for (const mode of ["Guided", "Advanced"]) {
  test(`the editor follows the interface language (${mode})`, async ({ page }) => {
    await createProject(page, "Look");
    await insertSection(page, PATTERNS.hero);
    await page.getByRole("radio", { name: mode }).click();
    expect(
      (await look(page, `editor-${mode.toLowerCase()}`, { fills: ".editor" })).join("\n"),
    ).toBe("");
  });
}

test("list view, row menu, rename and delete follow the interface language", async ({ page }) => {
  await createProject(page, "First");
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("radio", { name: "List" }).click();
  await expect(page.locator(".project-row")).toHaveCount(1);
  const problems = await look(page, "home-list", { fills: "main" });
  const actions = page.getByRole("button", { name: "Actions for First" });
  const open = async (item?: string) => {
    await actions.click();
    if (item) await page.getByRole("menuitem", { name: item }).click();
  };
  // A menu closes when the window is resized, so each overlay is checked at one size per pass.
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await open();
    problems.push(...(await look(page, "home-row-menu", { widths: [width] })));
    await page.keyboard.press("Escape");
  }
  for (const item of ["Rename", "Delete"]) {
    await open(item);
    // The menu, a dialog too, fades out while this one opens.
    await expect(page.getByRole("dialog", { name: new RegExp(item) })).toBeVisible();
    problems.push(...(await look(page, `home-${item.toLowerCase()}`)));
    await page.keyboard.press("Escape");
  }
  expect(problems.join("\n")).toBe("");
});

test("the insert library follows the interface language", async ({ page }) => {
  await createProject(page, "Library");
  const problems: string[] = [];
  for (const width of [390, 768, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("button", { name: "Insert" }).click();
    await expect(page.getByRole("dialog", { name: "Insert" })).toBeVisible();
    problems.push(...(await look(page, "insert", { widths: [width] })));
    await page.keyboard.press("Escape");
  }
  expect(problems.join("\n")).toBe("");
});

test("the editor drawers, assets and components follow the interface language", async ({
  page,
}) => {
  await createProject(page, "Drawers");
  await insertSection(page, PATTERNS.hero);
  const narrow = { widths: [390, 768] };
  const open = async (name: string) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.getByRole("button", { name, exact: true }).click();
  };
  await canvas(page).locator("h1").first().click();
  await open("Inspector");
  const problems = await look(page, "editor-inspector-drawer", narrow);
  await page.setViewportSize({ width: 768, height: 900 });
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Close panel" })
    .click({ force: true })
    .catch(() => {});
  await open("Sidebar");
  await page.getByRole("tab", { name: "Assets" }).click();
  problems.push(...(await look(page, "editor-assets", narrow)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("tab", { name: "Components" }).click();
  problems.push(...(await look(page, "editor-components", { widths: [1440] })));
  expect(problems.join("\n")).toBe("");
});

test("the frames canvas follows the interface language", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Screens");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "New frame" }).click();
  expect((await look(page, "editor-frames", { fills: ".editor" })).join("\n")).toBe("");
});
