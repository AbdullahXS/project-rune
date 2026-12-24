import type { Page } from "@playwright/test";
import { test, expect as within } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

/** Particles, smoke and words that turn to dust, made and changed by hand. */

// Without a graphics chip, as on GitHub, one step of a flow can hold the page for seconds.
test.describe.configure({ timeout: 420_000 });
const expect = within.configure({ timeout: 30_000 });

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const shot = (page: Page, name: string) =>
  process.env.RUNE_SHOTS
    ? page.screenshot({ path: `${process.env.RUNE_SHOTS}/${name}.png` })
    : null;

async function add(page: Page, ...path: string[]) {
  await page.getByRole("button", { name: "Add layer" }).click();
  for (const name of path) await page.getByRole("menuitem", { name, exact: true }).click();
}

async function start(page: Page, name: string) {
  await createProject(page, name);
  await page.getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("4");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("button", { name: "Add layer" })).toBeVisible();
}

/** Pixels of the stage in the colour of flames, as a person sees them. */
async function flames(page: Page) {
  const picture = await page.getByRole("img", { name: "Composition preview" }).screenshot();
  return page.evaluate(async (data) => {
    const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
    const image = await createImageBitmap(blob);
    const g = new OffscreenCanvas(image.width, image.height).getContext("2d");
    if (!g) return 0;
    g.drawImage(image, 0, 0);
    const p = g.getImageData(0, 0, image.width, image.height).data;
    let count = 0;
    for (let i = 0; i < p.length; i += 4) {
      const [r, green, b] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0];
      if (r > 180 && green > 60 && green < r - 30 && b < 110) count++;
    }
    return count;
  }, picture.toString("base64"));
}

test("snow falls from the first frame, is changed, cut and undone", async ({ page }) => {
  await start(page, "Snow");
  await add(page, "Particles", "Snow");
  const rate = inspector(page).getByRole("textbox", { name: "Particles Per second", exact: true });
  await expect(rate).toBeVisible();
  await expect(page.getByTestId("point-Emitter Position")).toBeVisible();
  await shot(page, "snow");
  const before = Number(await rate.inputValue());
  await rate.fill("400");
  await rate.press("Enter");
  await expect(rate).toHaveValue("400");
  await page.keyboard.press("Escape");
  await inspector(page)
    .getByRole("combobox", { name: "Particle shape" })
    .selectOption({ label: "Squares" });
  await expect(inspector(page).getByRole("textbox", { name: "Rotation from" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rate).toHaveValue(String(before));
});

test("words turn to dust and are still words", async ({ page }) => {
  await start(page, "Dust");
  await add(page, "Text");
  await page.getByRole("radio", { name: "Presets" }).click({ force: true });
  const presets = page.getByRole("complementary", { name: "Presets" });
  await presets.getByRole("combobox", { name: "Category" }).selectOption("matter");
  await expect(presets.locator("canvas[data-drawn]").first()).toBeAttached({ timeout: 120_000 });
  await page.waitForTimeout(2500);
  await shot(page, "matter-presets");
  await presets.getByRole("button", { name: "To dust", exact: true }).click();
  await expect(presets.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Text dust").first()).toBeVisible();
  await page.waitForTimeout(500);
  await presets.getByRole("button", { name: "On fire", exact: true }).click();
  await expect(page.getByText("Text fire").first()).toBeVisible();
  await page.getByRole("radio", { name: "Properties" }).click({ force: true });
  const words = inspector(page).getByRole("textbox", { name: "Text", exact: true });
  await words.fill("Ash");
  await words.blur();
  await expect(words).toHaveValue("Ash");
  await page.keyboard.press("Escape");
  // A moment in the middle of the way.
  if (process.env.RUNE_SHOTS) await page.mouse.click(900, 588);
  await page.waitForTimeout(6000);
  await shot(page, "dust");
});

test("fire is added, catches up by itself and gets another source", async ({ page }) => {
  await start(page, "Fire");
  await add(page, "Smoke and fire", "Fire");
  const panel = inspector(page);
  await expect(panel.getByText("Source 1", { exact: true })).toBeVisible();
  // The flow began before the layer; the stage works its way there in the background.
  await expect.poll(() => flames(page), { timeout: 180_000 }).toBeGreaterThan(200);
  await shot(page, "fire");
  await panel.getByRole("button", { name: "Add source" }).click();
  await expect(panel.getByText("Source 4", { exact: true })).toBeVisible();
  await expect(page.getByTestId("point-Source 4 Position")).toBeVisible();
  await panel.getByRole("button", { name: "Remove Source 4" }).click();
  await expect(panel.getByText("Source 4", { exact: true })).toHaveCount(0);
});
