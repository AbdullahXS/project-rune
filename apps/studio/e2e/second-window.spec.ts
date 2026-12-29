/** Panels in a second window: one project in two windows, with one owner (ADR-0030). */
import { expect, type Page, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  waitSaved,
} from "./helpers.ts";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const layers = (page: Page) => page.getByRole("complementary", { name: "Pages and layers" });

async function windowMenu(page: Page, item: string) {
  await page.getByRole("menuitem", { name: "Window", exact: true }).click();
  await page.getByRole("menuitem", { name: "Second window" }).click();
  await page
    .getByRole("menu", { name: "Second window" })
    .getByRole("menuitemcheckbox", { name: item, exact: true })
    .click();
}

async function moveOut(page: Page, item: string): Promise<Page> {
  const opened = page.waitForEvent("popup");
  await windowMenu(page, item);
  return opened;
}

async function start(page: Page) {
  await createProject(page, "Two windows");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  await canvas(page).locator("h1").first().click();
}

const size = (side: Page) => inspector(side).getByRole("textbox", { name: "Size", exact: true });
const headingSize = (page: Page) =>
  canvas(page)
    .locator("h1")
    .first()
    .evaluate((e) => getComputedStyle(e).fontSize);

test("edit in one window, undo in the other, and close it", async ({ page }) => {
  await start(page);
  const before = await headingSize(page);
  const side = await moveOut(page, "Inspector");
  await expect(inspector(side)).toBeVisible();
  await expect(inspector(page)).toHaveCount(0);
  // The same theme and styles.
  const ground = (p: Page) => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await ground(side)).toBe(await ground(page));

  await size(side).fill("77");
  await size(side).press("Enter");
  await expect.poll(() => headingSize(page)).toBe("77px");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => headingSize(page)).toBe(before);
  await expect(size(side)).not.toHaveValue("77");
  // Keys work from the second window too.
  await inspector(side).getByRole("heading").first().click();
  await side.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => headingSize(page)).toBe("77px");

  // Selection follows both ways.
  await layers(page)
    .getByRole("row", { name: /Hero copy/ })
    .click();
  await expect(inspector(side).getByRole("heading", { name: "Hero copy" })).toBeVisible();

  // What is still being typed when the window goes is kept.
  await canvas(page).locator("h1").first().click();
  await size(side).fill("55");
  await side.close({ runBeforeUnload: true });
  await expect(inspector(page)).toBeVisible();
  await expect.poll(() => headingSize(page)).toBe("55px");
  await waitSaved(page);
});

test("layers, menus and the preview work there, and Bring back returns them", async ({ page }) => {
  await start(page);
  const side = await moveOut(page, "Layers");
  await expect(layers(side)).toBeVisible();
  await expect(layers(page)).toHaveCount(0);
  // A menu opens in the window of its button.
  await layers(side).getByRole("button", { name: "Panel display" }).click();
  await expect(side.getByRole("menuitemradio", { name: "Compact" })).toBeInViewport();
  await side.getByRole("menuitemradio", { name: "Compact" }).click();
  await expect(side.locator("html")).toHaveAttribute("data-density", "compact");
  await layers(side)
    .getByRole("row", { name: /Hero copy/ })
    .click();
  await expect(inspector(page).getByRole("heading", { name: "Hero copy" })).toBeVisible();
  await layers(side)
    .getByRole("row", { name: /Hero copy/ })
    .press("F2");
  await layers(side).getByRole("textbox").last().fill("Renamed there");
  await side.keyboard.press("Enter");
  await expect(inspector(page).getByRole("heading", { name: "Renamed there" })).toBeVisible();

  await side.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = side.frameLocator('iframe[title="Full preview"]').locator("h1");
  await expect(preview).toHaveText(await canvas(page).locator("h1").innerText());
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(layers(side).getByRole("row", { name: /Hero copy/ })).toBeVisible();

  const gone = side.waitForEvent("close");
  // The window closes under the click, which Firefox reports as a click that failed.
  await side
    .getByRole("button", { name: "Bring back" })
    .click()
    .catch(() => {});
  await gone;
  await expect(layers(page)).toBeVisible();
});

test("the window comes back after a reload, in its place, and closes with the editor", async ({
  page,
}) => {
  await start(page);
  const side = await moveOut(page, "Inspector");
  await side.setViewportSize({ width: 700, height: 500 });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("rune.second-window")))
    .toContain('"width":700');
  await waitSaved(page);

  const gone = side.waitForEvent("close");
  const again = page.waitForEvent("popup");
  await page.reload();
  await gone;
  const back = await again;
  await advancedMode(page);
  await expect(inspector(back)).toBeVisible();
  expect(await back.evaluate(() => innerWidth)).toBe(700);

  // Leaving the project takes the window along; it is there again on return.
  const left = back.waitForEvent("close");
  await page.getByRole("button", { name: "Back to projects" }).click();
  await left;
  const third = page.waitForEvent("popup");
  await page
    .getByRole("button", { name: /Two windows/ })
    .first()
    .click();
  await expect(inspector(await third)).toBeVisible();
});

test("a refused window is said, and nothing is lost from the editor", async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const open = window.open.bind(window);
    let refuse = true;
    window.open = (...args) => {
      if (!refuse) return open(...args);
      refuse = false;
      return null;
    };
  });
  await windowMenu(page, "Inspector");
  await expect(page.getByRole("alert")).toContainText("Second window blocked");
  await expect(inspector(page)).toBeVisible();
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(inspector(await opened)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the timeline and the film preview of a composition", async ({ page }) => {
  await createProject(page, "Film");
  await page
    .getByRole("region", { name: "Compositions" })
    .getByRole("button", { name: "New composition" })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByTestId("stage")).toBeVisible();
  const side = await moveOut(page, "Timeline");
  await expect(side.locator(".aside-timeline > *").first()).toBeVisible();
  await expect(page.locator(".comp-ws[data-no-timeline]")).toHaveCount(1);
  await side.getByRole("button", { name: "Preview", exact: true }).click();
  const film = side.getByRole("img", { name: "Film preview" });
  const stage = page.getByTestId("stage").locator("canvas").first();
  const width = (c: typeof film) => c.evaluate((e) => (e as HTMLCanvasElement).width);
  await expect.poll(async () => (await width(film)) === (await width(stage))).toBe(true);
  await side.close({ runBeforeUnload: true });
  await expect(page.locator(".comp-ws[data-no-timeline]")).toHaveCount(0);
});
