import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test("components: create, reuse, override, edit the main one, reset and detach", async ({
  page,
}, testInfo) => {
  await createProject(page, "Parts");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const headings = frame.locator("h1");
  const original = (await headings.textContent())!;

  await headings.click();
  await page.getByRole("tab", { name: "Components" }).click();
  await page.getByRole("button", { name: "Create from selection" }).click();
  const insert = page.getByRole("button", { name: /^Insert Component|^Insert / }).last();
  await insert.click();
  await expect(headings).toHaveCount(2);

  // Override the second one only.
  await headings.nth(1).click();
  const override = page.getByRole("textbox", { name: /text$/ });
  await override.fill("Just this one");
  await expect(headings.nth(1)).toHaveText("Just this one");
  await expect(headings.nth(0)).toHaveText(original);
  await page.screenshot({ path: testInfo.outputPath("instance.png") });

  // Editing the component reaches every instance that does not override.
  await page.getByRole("button", { name: "Edit component" }).click();
  await expect(headings).toHaveCount(1);
  await headings.click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("From the component");
  await expect(headings).toHaveText("From the component");
  await page.screenshot({ path: testInfo.outputPath("component.png") });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(headings.nth(0)).toHaveText("From the component");
  await expect(headings.nth(1)).toHaveText("Just this one");

  await headings.nth(1).click();
  await page.getByRole("button", { name: /^Reset .* text$/ }).click();
  await expect(headings.nth(1)).toHaveText("From the component");
  await page.getByRole("button", { name: "Detach" }).click();
  await headings.nth(0).click();
  await page.getByRole("button", { name: "Edit component" }).click();
  await headings.click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Changed again");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(headings.nth(0)).toHaveText("Changed again");
  await expect(headings.nth(1)).toHaveText("From the component");
  await waitSaved(page);
});
