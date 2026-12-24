/** The panels at a glance: sections told apart, values apart from fields, and settings for eyes. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 150_000 });

const start = async (page: Page, name: string) => {
  await createProject(page, name);
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
};
const button = (page: Page) => canvas(page).getByRole("link", { name: "Get started" });
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

/** Text drawn smaller than 12 px in the panels, with the words it draws. */
const small = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".panel *")]
      .filter(
        (e) =>
          !e.closest("svg, .ep, [data-look-skip], .sr-only") &&
          [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) &&
          Number.parseFloat(getComputedStyle(e).fontSize) < 12,
      )
      .map((e) => `${e.className}: ${e.textContent?.trim().slice(0, 30)}`),
  );

for (const what of ["button", "heading", "section", "page"] as const) {
  test(`${what}: no small print, and enough contrast in both themes`, async ({ page }) => {
    await start(page, "Readable");
    if (what === "button") await button(page).click();
    if (what === "heading") await canvas(page).locator("h1").click();
    if (what === "section") {
      await canvas(page)
        .locator("section")
        .first()
        .click({ position: { x: 5, y: 5 } });
    }
    if (what === "page") for (let i = 0; i < 4; i++) await page.keyboard.press("Escape");
    // Everything open, so that nothing hides from the check.
    for (const title of await inspector(page).locator('.ct-title[aria-expanded="false"]').all()) {
      await title.click();
    }
    expect(await small(page)).toEqual([]);
    const problems = await look(page, `readable-${what}`, { widths: [1024, 1440] });
    expect(problems.filter((p) => !p.includes("tx-font")).join("\n")).toBe("");
  });
}

test("each section carries its own mark, in the panel and in the strip", async ({ page }) => {
  await start(page, "Marks");
  await button(page).click();
  const hue = (name: string) =>
    inspector(page)
      .getByRole("region", { name, exact: true })
      .locator(".ct-mark")
      .evaluate((el) => getComputedStyle(el).color);
  const seen = await Promise.all(["Layout", "Typography", "Fill", "Motion", "Content"].map(hue));
  expect(new Set(seen).size).toBe(5);
  const strip = page
    .getByRole("navigation", { name: "Sections" })
    .getByRole("button", { name: "Go to Typography" });
  await expect(strip).toHaveCSS("color", seen[1] as string);
});

test("a measurement is read, and becomes a field only when asked", async ({ page }) => {
  await start(page, "Readouts");
  await button(page).click();
  const width = page.getByRole("group", { name: "Width", exact: true });
  await expect(width).toContainText("auto");
  await expect(field(page, "Width")).toHaveCount(0);
  await page.getByRole("button", { name: "Set width" }).click();
  await expect(field(page, "Width")).toBeFocused();
  await page.keyboard.type("240");
  await expect(button(page)).toHaveCSS("width", "240px");
});

test("a number is dragged by its name, never by the field", async ({ page }) => {
  await start(page, "Dragging");
  await canvas(page).locator("h1").click();
  const size = field(page, "Size");
  await size.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const was = await canvas(page)
    .locator("h1")
    .evaluate((el) => getComputedStyle(el).fontSize);
  const drag = async (box: { x: number; y: number; height: number }) => {
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 46, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
  };
  await drag((await size.boundingBox())!);
  await expect(canvas(page).locator("h1")).toHaveCSS("font-size", was);
  await size.blur();
  const label = inspector(page)
    .locator(".ct-label[data-scrub]")
    .filter({ hasText: /^Size$/ });
  await drag((await label.boundingBox())!);
  await expect(canvas(page).locator("h1")).not.toHaveCSS("font-size", was);
  await undo(page);
  await expect(canvas(page).locator("h1")).toHaveCSS("font-size", was);
});

test("a name is a heading until it is renamed: double-click, F2 or menu", async ({ page }) => {
  await start(page, "Names");
  await button(page).click();
  const title = (name: string) => inspector(page).getByRole("heading", { name, exact: true });
  await expect(title("Get started")).toBeVisible();
  await expect(field(page, "Name")).toHaveCount(0);
  await title("Get started").dblclick();
  await field(page, "Name").fill("Main button");
  await page.keyboard.press("Enter");
  await expect(title("Main button")).toBeVisible();
  await page.getByRole("button", { name: "Element actions" }).click();
  await page.getByRole("menuitem", { name: /^Rename/ }).click();
  await expect(field(page, "Name")).toBeFocused();
  await field(page, "Name").fill("Dropped");
  await page.keyboard.press("Escape");
  await expect(title("Main button")).toBeVisible();
  await inspector(page).getByRole("button", { name: "Element actions" }).focus();
  await page.keyboard.press("F2");
  await expect(field(page, "Name")).toHaveValue("Main button");
});

test("appearance: every choice applies at once and is kept", async ({ page }) => {
  await start(page, "Appearance");
  await button(page).click();
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  const html = page.locator("html");
  // The slider has to be there without the editor ever having been opened.
  await page.reload();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const line = () =>
    dialog.locator(".ct-track").evaluate((el) => getComputedStyle(el, "::before").height);
  await expect.poll(line).toBe("4px");
  await dialog.getByRole("slider", { name: "Interface size" }).press("End");
  await expect(html).toHaveCSS("--ui-scale", "1.5");
  for (const [label, name, value] of [
    ["Higher contrast", "data-contrast", "more"],
    ["Reduced motion", "data-motion", "reduced"],
    ["Colour-blind-safe hues", "data-hues", "safe"],
    ["Large targets", "data-targets", "large"],
    ["Show names on icons", "data-names", "shown"],
  ] as const) {
    await dialog.getByText(label).click();
    await expect(html).toHaveAttribute(name, value);
  }
  await dialog.getByRole("radio", { name: "Compact" }).click();
  await expect(html).toHaveAttribute("data-density", "compact");
  expect((await look(page, "appearance-dialog", { widths: [1024, 1440] })).join("\n")).toBe("");
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await expect(html).toHaveAttribute("data-names", "shown");
  await expect(html).toHaveCSS("--ui-scale", "1.5");
  // The largest dialog still fits the window, with its buttons.
  await page.getByRole("button", { name: "New project" }).first().click();
  await expect(page.getByRole("button", { name: "Create" })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: /Appearance/ })
    .first()
    .click();
  await advancedMode(page);
  await canvas(page).locator("h1").click();
  // The names are there, the targets are large, and everything is still on the screen.
  await expect(inspector(page).locator(".ct-icon .ct-name").first()).toBeVisible();
  const lock = (await inspector(page)
    .getByRole("button", { name: "Lock", exact: true })
    .boundingBox())!;
  expect(lock.height).toBeGreaterThanOrEqual(40);
  expect((await look(page, "appearance-editor", { widths: [1024, 1440] })).join("\n")).toBe("");
});
