import { expect, test } from "./fixtures.ts";
import { createProject, insertSection, PATTERNS } from "./helpers.ts";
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
