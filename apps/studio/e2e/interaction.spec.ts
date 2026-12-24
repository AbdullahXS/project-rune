/** Direct manipulation on the canvas, and the clipboard between projects. */
import { createRequire } from "node:module";
import { expect, type Page, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

const require = createRequire(import.meta.url);

async function poster(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(canvas(page).locator("section")).toHaveCSS("width", "1080px");
}

/** Canvas pixels of artboard coordinates, read once the view has settled. */
async function artboard(page: Page) {
  const b = (await canvas(page).locator("section").boundingBox())!;
  const scale = b.width / 1080;
  return (x: number, y: number) => [b.x + x * scale, b.y + y * scale] as const;
}

async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

test("marquee, group, ungroup, align, distribute, resize and rotate", async ({ page }) => {
  await poster(page, "Shapes");
  const at = await artboard(page);
  const shapes = canvas(page).locator(".rv");
  for (const [x, y] of [
    [100, 100],
    [350, 160],
    [800, 220],
  ] as const) {
    await page.keyboard.press("r");
    await drag(page, at(x, y), at(x + 150, y + 120));
  }
  await expect(shapes).toHaveCount(3);
  const rects = () =>
    shapes.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
      }),
    );

  // A marquee from the empty artboard takes all three.
  await page.keyboard.press("Escape");
  await drag(page, at(40, 40), at(1040, 600));
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector).toContainText("3 elements selected");

  await advancedMode(page);
  const bar = page.getByRole("toolbar", { name: "Align and distribute" });
  await bar.getByRole("button", { name: "Distribute horizontally" }).click();
  await expect
    .poll(async () => {
      const [a, b, c] = (await rects()).sort((m, n) => m.x - n.x);
      return Math.abs(b!.x - a!.x - a!.w - (c!.x - b!.x - b!.w));
    })
    .toBeLessThanOrEqual(2);
  await bar.getByRole("button", { name: "Align top" }).click();
  await expect.poll(async () => new Set((await rects()).map((r) => r.y)).size).toBe(1);
  await undo(page);
  await expect.poll(async () => new Set((await rects()).map((r) => r.y)).size).toBe(3);

  await page.keyboard.press("Control+g");
  await expect(inspector).not.toContainText("elements selected");
  await page.keyboard.press("Control+Shift+G");
  await expect(inspector).toContainText("3 elements selected");

  // One shape: resize from the corner, then turn it.
  await page.keyboard.press("Escape");
  await shapes.first().click();
  const before = (await shapes.first().boundingBox())!;
  const corner = (await page.getByTestId("handle-se").boundingBox())!;
  await drag(
    page,
    [corner.x + corner.width / 2, corner.y + corner.height / 2],
    [corner.x + 80, corner.y + 60],
  );
  await expect
    .poll(async () => (await shapes.first().boundingBox())!.width)
    .toBeGreaterThan(before.width + 40);
  const turn = (await page.getByTestId("rotate-ne").boundingBox())!;
  await drag(page, [turn.x + 5, turn.y + 5], [turn.x + 120, turn.y + 90]);
  await expect
    .poll(() => shapes.first().evaluate((el) => getComputedStyle(el).transform))
    .toContain("matrix");
});

test("zoom, pan and ruler guides", async ({ page }) => {
  await poster(page, "View");
  const zoom = page.getByRole("button", { name: /zoom to 100%/ });
  const fitted = await zoom.textContent();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoom).not.toHaveText(fitted!);
  await zoom.click();
  await expect(zoom).toHaveText("100%");

  const board = canvas(page).locator("section");
  const start = (await board.boundingBox())!;
  const view = (await page.locator(".canvas-scroll").boundingBox())!;
  const middle = [view.x + view.width / 2, view.y + view.height / 2] as const;
  await page.keyboard.press("h");
  await drag(page, middle, [middle[0] - 120, middle[1] - 80]);
  await expect.poll(async () => (await board.boundingBox())!.x).toBeLessThan(start.x - 80);
  await page.keyboard.press("v");
  await page.mouse.move(...middle);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 300);
  await page.keyboard.up("Control");
  await expect(zoom).not.toHaveText("100%");
  await page.keyboard.press("Control+0");

  await page.getByRole("button", { name: "Guides" }).click();
  await page.getByRole("menuitem", { name: /vertical/i }).click();
  const guide = page.getByRole("button", { name: /^Vertical guide at/ });
  await expect(guide).toBeVisible();
  const label = await guide.getAttribute("aria-label");
  await guide.press("ArrowRight");
  await expect(guide).not.toHaveAttribute("aria-label", label!);
  await guide.press("Delete");
  await expect(guide).toHaveCount(0);
});

test("copy in one project, paste into another", async ({ page }) => {
  await createProject(page, "Source");
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").first().click();
  await page.keyboard.press("Control+c");
  await createProject(page, "Target");
  await insertSection(page, PATTERNS.hero);
  await expect(canvas(page).locator("h1")).toHaveCount(1);
  await canvas(page).locator("p").first().click();
  await page.keyboard.press("Control+v");
  await expect(canvas(page).locator("h1")).toHaveCount(2);
  await undo(page);
  await expect(canvas(page).locator("h1")).toHaveCount(1);
});

test("an uploaded font is kept with the project", async ({ page }) => {
  await createProject(page, "Fonts");
  await page.getByRole("radio", { name: "Advanced" }).click();
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload fonts" }).click();
  await (await chooser).setFiles(
    require.resolve("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"),
  );
  const assets = page.getByRole("tabpanel", { name: "Assets" });
  await expect(assets).toContainText(/geist/i);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Assets" }).click();
  await expect(page.getByRole("tabpanel", { name: "Assets" })).toContainText(/geist/i);
});
