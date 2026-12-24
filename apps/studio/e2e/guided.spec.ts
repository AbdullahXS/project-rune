/** Guided: steps for whatever is selected, answered on the element, by pointer and by keyboard. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 120_000 });

const step = async (page: Page, name: string) => {
  await page.getByRole("tab", { name, exact: true }).click();
  await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
};
const choose = (page: Page, group: string, option: string) =>
  page
    .getByRole("radiogroup", { name: group, exact: true })
    .getByRole("radio", { name: option, exact: true })
    .click();
const button = (page: Page) => canvas(page).getByRole("link", { name: "Get started" });

test("only the steps that apply, and the last one is remembered", async ({ page }) => {
  await createProject(page, "Steps");
  await insertSection(page, PATTERNS.hero);
  await button(page).click();
  const steps = page.getByRole("tablist", { name: "Steps" }).getByRole("tab");
  await expect(steps).toHaveText([
    "Look",
    "Words",
    "Colour",
    "Shape",
    "Space",
    "Movement",
    "Phone",
  ]);
  await step(page, "Shape");
  await canvas(page)
    .locator("section")
    .first()
    .click({ position: { x: 5, y: 5 } });
  await expect(page.getByRole("tab", { name: "Arrange" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Shape" })).toHaveAttribute("aria-selected", "true");
  // Words for a section make no sense; nothing selected has the project's own steps.
  await expect(page.getByRole("tab", { name: "Words" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(steps).toHaveText(["Look", "Words", "Colour", "Space"]);
});

test("a look says what it changed, can be reset, and undone in one step", async ({ page }) => {
  await createProject(page, "Looks");
  await insertSection(page, PATTERNS.hero);
  await button(page).click();
  await step(page, "Look");
  await expect(page.getByRole("button", { name: "Reset step" })).toHaveCount(0);
  await choose(page, "Purpose", "Second choice");
  await expect(button(page)).toHaveCSS("border-top-width", "1px");
  await page.getByText(/^Changed: /).click();
  await expect(page.locator(".gd-changed dl")).toContainText("Text colour");
  await undo(page);
  await expect(button(page)).toHaveCSS("border-top-width", "0px");
  await choose(page, "Character", "Pill");
  await expect(button(page)).toHaveCSS("border-top-left-radius", "9999px");
  await choose(page, "Purpose", "Quiet");
  await page.getByRole("button", { name: "Reset step" }).click();
  await expect(button(page)).not.toHaveCSS("border-top-left-radius", "9999px");
  await expect(button(page)).toHaveCSS("background-color", "rgb(61, 90, 254)");
  await expect(page.getByRole("button", { name: "Reset step" })).toHaveCount(0);
});

test("surprise me is one undo step, and the same for all like this", async ({ page }) => {
  await createProject(page, "Surprise");
  await insertSection(page, PATTERNS.features);
  const cards = canvas(page).locator("h3");
  await cards.first().click();
  const seen = () =>
    cards.evaluateAll((all) =>
      all.map((el) => {
        const s = getComputedStyle(el);
        return [s.color, s.backgroundColor, s.fontWeight, s.fontStyle, s.lineHeight].join();
      }),
    );
  const before = await seen();
  await page.getByRole("button", { name: "Surprise me" }).click();
  await expect.poll(async () => (await seen())[0]).not.toBe(before[0]);
  await undo(page);
  await expect.poll(seen).toEqual(before);

  await step(page, "Look");
  await choose(page, "Whole look", "Marked");
  await expect.poll(async () => (await seen())[1]).toBe(before[1]);
  await page.getByRole("button", { name: /^Same for all like this \(2\)$/ }).click();
  await expect.poll(async () => new Set(await seen()).size).toBe(1);
  await expect(page.getByText("The other 2 are the same now.")).toBeVisible();
  await undo(page);
  await expect.poll(async () => (await seen())[1]).toBe(before[1]);
});

test("words, arrangement, movement and the phone version", async ({ page }) => {
  await createProject(page, "Every step");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1");
  await heading.click();
  await choose(page, "Role", "Heading");
  await expect(heading).toHaveCSS("font-size", "36px");
  await page.getByRole("button", { name: "Italic" }).click();
  await expect(heading).toHaveCSS("font-style", "italic");
  await step(page, "Colour");
  await choose(page, "Gradient letters", "Gradient 1");
  await expect(heading).toHaveCSS("-webkit-text-fill-color", "rgba(0, 0, 0, 0)");

  await step(page, "Phone");
  await page.getByRole("slider", { name: "Text size on phone" }).press("ArrowLeft");
  await expect(heading).toHaveCSS("font-size", "36px");
  await page.getByRole("button", { name: "Show on phone" }).click();
  await expect(heading).toHaveCSS("font-size", "35px");
  await page.getByRole("button", { name: "Back to the large screen" }).click();

  await button(page).click();
  await page.getByRole("navigation", { name: "Inside" }).getByRole("button").last().click();
  await step(page, "Arrange");
  const row = button(page).locator("..");
  await choose(page, "Arrangement", "Column");
  await expect(row).toHaveCSS("flex-direction", "column");
  await page.getByRole("slider", { name: "Overlap" }).press("End");
  await expect(row.locator("a").nth(1)).toHaveCSS("margin-top", "-80px");
  await page.getByRole("slider", { name: "Overlap" }).press("Home");
  await page.getByRole("button", { name: "Move Get started" }).press("ArrowDown");
  await expect(row.locator("a").first()).toHaveText("Learn more");

  await step(page, "Movement");
  await choose(page, "When it appears", "Rise up");
  await expect(
    page
      .getByRole("radiogroup", { name: "When it appears" })
      .getByRole("radio", { name: "Rise up" }),
  ).toBeChecked();
  await page.getByRole("slider", { name: "Strength" }).press("End");
  await expect(page.getByRole("slider", { name: "Strength" })).toHaveAttribute(
    "aria-valuetext",
    "Bold",
  );
});

test("several elements and the whole page", async ({ page }) => {
  await createProject(page, "Others");
  await insertSection(page, PATTERNS.hero);
  await button(page).click();
  await canvas(page)
    .getByRole("link", { name: "Learn more" })
    .click({ modifiers: ["Shift"] });
  await expect(page.getByRole("heading", { name: "2 elements selected" })).toBeVisible();
  await step(page, "Look");
  await choose(page, "Character", "Pill");
  for (const name of ["Get started", "Learn more"]) {
    await expect(canvas(page).getByRole("link", { name })).toHaveCSS(
      "border-top-left-radius",
      "9999px",
    );
  }
  await undo(page);
  await expect(button(page)).not.toHaveCSS("border-top-left-radius", "9999px");

  for (let i = 0; i < 4; i++) await page.keyboard.press("Escape");
  await step(page, "Look");
  await choose(page, "Light or dark", "Dark");
  await page.getByRole("radiogroup", { name: "Palette" }).getByRole("radio").first().click();
  const ground = () =>
    canvas(page)
      .locator("body")
      .evaluate((b) => getComputedStyle(b).backgroundColor);
  await expect.poll(ground).not.toBe("rgb(255, 255, 255)");
  await undo(page);
  await expect.poll(ground).toBe("rgb(255, 255, 255)");
  await choose(page, "Spacing mood", "Airy");
  await step(page, "Words");
  await choose(page, "Font pair", "Playfair & Source Sans");
  await expect(canvas(page).locator("h1")).toHaveCSS("font-family", /Playfair Display/);
});

test("everything by keyboard: steps, choices and spoken values", async ({ page }) => {
  await createProject(page, "Keyboard");
  await insertSection(page, PATTERNS.hero);
  await button(page).click();
  await page.getByRole("tab", { name: "Look" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Words" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  const purpose = page.getByRole("radiogroup", { name: "Purpose" });
  // One stop for Tab, on the choice that is worn.
  await expect(purpose.locator('[tabindex="0"]')).toHaveCount(1);
  await purpose.getByRole("radio", { name: "Main action" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(purpose.getByRole("radio", { name: "Second choice" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(purpose.getByRole("radio", { name: "Second choice" })).toBeChecked();
  await page.getByRole("tab", { name: "Space" }).click();
  await expect(page.getByRole("slider", { name: "Space inside" })).toHaveAttribute(
    "aria-valuetext",
    /Tight|Comfortable|Roomy|Airy/,
  );
  await page.getByRole("button", { name: "Next" }).press("Enter");
  await expect(page.getByRole("tab", { name: "Movement" })).toBeFocused();
});

for (const name of ["Look", "Words", "Colour", "Shape", "Space", "Movement", "Phone"]) {
  test(`the step ${name} follows the interface language in both themes`, async ({ page }) => {
    await createProject(page, "Language");
    await insertSection(page, PATTERNS.hero);
    await button(page).click();
    await step(page, name);
    const problems = await look(page, `guided-${name.toLowerCase()}`, { widths: [1024, 1440] });
    expect(problems.join("\n")).toBe("");
  });
}
