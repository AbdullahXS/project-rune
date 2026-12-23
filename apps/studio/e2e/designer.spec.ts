import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("auto layout grid, sizing, corners, scrubbing and copying a style", async ({ page }) => {
  await createProject(page, "Designer");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("radio", { name: "Advanced" }).click();
  const heading = canvas(page).locator("h1").first();
  const css = (name: string) =>
    heading.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), name);
  await heading.click();

  const action = canvas(page).getByRole("link", { name: "Get started" });
  await action.click();
  await page
    .getByRole("radiogroup", { name: "width sizing" })
    .getByRole("radio", { name: "Fixed" })
    .click();
  await expect.poll(() => action.evaluate((el) => getComputedStyle(el).width)).toBe("240px");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const border = inspector.getByRole("button", { name: /^Border/ });
  if ((await border.getAttribute("aria-expanded")) !== "true") await border.click();
  await page.getByRole("button", { name: "Each corner" }).click();
  await page.getByRole("textbox", { name: "Top left", exact: true }).fill("12");
  await expect
    .poll(() => action.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))
    .toBe("12px");
  await heading.click();

  // Dragging across a number field changes it.
  const size = page.getByRole("textbox", { name: "Size", exact: true });
  await size.fill("20");
  await heading.click();
  await size.blur();
  await size.scrollIntoViewIfNeeded();
  const box = (await size.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => css("font-size")).toBe("30px");

  await page.keyboard.press("Control+Alt+c");
  const other = canvas(page).locator("p").first();
  await other.click();
  await page.keyboard.press("Control+Alt+v");
  await expect.poll(() => other.evaluate((el) => getComputedStyle(el).fontSize)).toBe("30px");
  await undo(page);
  await expect.poll(() => other.evaluate((el) => getComputedStyle(el).fontSize)).not.toBe("30px");
});

test("layers can be found, hidden and locked from the list", async ({ page }) => {
  await createProject(page, "Layers");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("radio", { name: "Advanced" }).click();
  await page.getByRole("searchbox", { name: "Find layers" }).fill("headline");
  await page.getByRole("list", { name: "Matching layers" }).getByRole("button").first().click();
  await expect(page.getByRole("complementary", { name: "Inspector" })).toContainText("Heading");
  await page.getByRole("searchbox", { name: "Find layers" }).fill("");
  const row = page.getByRole("treegrid", { name: "Layers" }).getByRole("row").first();
  await row.hover();
  await row.getByRole("button", { name: /^Hide / }).click();
  await expect(canvas(page).locator("h1")).toBeHidden();
  await row.getByRole("button", { name: /^Show / }).click();
  await expect(canvas(page).locator("h1")).toBeVisible();
  await row.getByRole("button", { name: /^Lock / }).click();
  await expect(row.getByRole("button", { name: /^Unlock / })).toBeVisible();
});

test("Alt measures distances and Shift+G shows the layout grid", async ({ page }) => {
  await createProject(page, "Measure");
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").first().click();
  await page.keyboard.press("Shift+G");
  await expect(page.getByTestId("layout-grid").locator("span")).toHaveCount(12);
  await page.keyboard.press("Shift+G");
  await expect(page.getByTestId("layout-grid")).toHaveCount(0);
  await canvas(page).locator("p").first().hover();
  await page.keyboard.down("Alt");
  await expect(page.getByTestId("measure").first()).toContainText(/\d+/);
  await page.keyboard.up("Alt");
  await expect(page.getByTestId("measure")).toHaveCount(0);
});
