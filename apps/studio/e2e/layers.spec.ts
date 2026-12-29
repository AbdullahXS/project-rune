import type { Page } from "@playwright/test";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

const topRow = (page: Page, name: string) =>
  page
    .locator('[role="row"][aria-level="1"]')
    .filter({ has: page.getByText(name, { exact: true }) });

async function setup(page: Page) {
  await createProject(page, "Layers");
  await insertSection(page, PATTERNS.nav);
  await insertSection(page, PATTERNS.hero);
  await insertSection(page, PATTERNS.features);
  await advancedMode(page);
  await expect(page.getByRole("treegrid", { name: "Layers" })).toBeVisible();
}

/** Visible top-level section order, identified by the compiled tag + first heading/link text. */
const order = (page: Page) =>
  canvas(page)
    .locator("body")
    .evaluate((body) =>
      Array.from(body.children).map(
        (el) =>
          el.tagName.toLowerCase() +
          ":" +
          (el.querySelector("h1,h2,a")?.textContent ?? "").slice(0, 12),
      ),
    );

test("dragging a section in the layer tree reorders the page", async ({ page }) => {
  await setup(page);
  const before = await order(page);
  expect(before).toHaveLength(3);

  // Collapse so the three sections are adjacent rows.
  for (const name of ["Header", "Hero", "Features"]) {
    const btn = topRow(page, name)
      .getByRole("button", { name: `Collapse ${name}` })
      .first();
    if (await btn.count()) await btn.click();
  }
  const header = topRow(page, "Header");
  const features = topRow(page, "Features");
  await expect(features).toBeVisible();

  // Drop Features on the top edge of Header: it becomes the first section.
  // In steps, as a hand does it: a single jump gives WebKit no time to say where the drop goes.
  await features.dragTo(header, { targetPosition: { x: 40, y: 2 }, steps: 10 });
  await expect.poll(() => order(page)).toEqual([before[2], before[0], before[1]]);
});

test("a section cannot be dropped into a button or text", async ({ page }) => {
  await setup(page);
  const before = await order(page);
  const nodeCount = () => page.locator('[role="row"]').count();
  const rowsBefore = await nodeCount();

  const hero = topRow(page, "Hero");
  await hero.getByRole("button", { name: "Collapse Hero" }).click();
  const target = page
    .locator('[role="row"]')
    .filter({ has: page.getByText("Get started", { exact: true }) })
    .first();
  await expect(target).toBeVisible();
  // Manual pointer drag so the refusal hint can be observed before the drop.
  const from = await hero.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("rows are not laid out");
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 70, from.y + from.height / 2 + 6, { steps: 4 });
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 12 });
  await expect(page.getByText(/^Not allowed:/)).toBeVisible();
  await page.mouse.up();
  expect(await order(page)).toEqual(before);
  // Hero is still a top-level row and the canvas still has three sections.
  await expect(topRow(page, "Hero")).toBeVisible();
  await expect(canvas(page).locator("body > *")).toHaveCount(3);
  expect(rowsBefore).toBeGreaterThan(3);
});

test("Alt+ArrowUp / Alt+ArrowDown move the selected section", async ({ page }) => {
  await setup(page);
  const before = await order(page);
  await topRow(page, "Hero").getByText("Hero", { exact: true }).click();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => order(page)).toEqual([before[1], before[0], before[2]]);
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => order(page)).toEqual(before);
});

test("hide and lock from the row menu", async ({ page }) => {
  await setup(page);
  const frame = canvas(page);
  const hero = topRow(page, "Hero");

  // Hide
  await hero.getByRole("button", { name: "Actions for Hero" }).click();
  await page.getByRole("menuitem", { name: /^Hide/ }).click();
  await expect(frame.locator("body > *")).toHaveCount(2);
  await expect(hero.getByRole("button", { name: "Show Hero" })).toBeVisible();

  // Show again
  await hero.getByRole("button", { name: "Actions for Hero" }).click();
  await page.getByRole("menuitem", { name: /^Show/ }).click();
  await expect(frame.locator("body > *")).toHaveCount(3);
  await expect(hero.getByRole("button", { name: "Show Hero" })).toHaveCount(0);

  // Lock
  await hero.getByRole("button", { name: "Actions for Hero" }).click();
  await page.getByRole("menuitem", { name: /^Lock/ }).click();
  await expect(hero.getByRole("button", { name: "Unlock Hero" })).toBeVisible();
  await hero.getByText("Hero", { exact: true }).click();
  await expect(page.getByText("This element is locked.")).toBeVisible();

  // Unlock
  await hero.getByRole("button", { name: "Actions for Hero" }).click();
  await page.getByRole("menuitem", { name: /^Unlock/ }).click();
  await expect(hero.getByRole("button", { name: "Unlock Hero" })).toHaveCount(0);
});

test("a list of 2,000 layers draws only those in sight", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  test.setTimeout(120_000);
  await page.goto("/");
  const { id, nodes } = await page.evaluate(async () => {
    const path = "/src/testing/big-document.ts";
    const module = await import(/* @vite-ignore */ path);
    return module.seedBigProject() as Promise<{ id: string; nodes: number }>;
  });
  expect(nodes).toBeGreaterThanOrEqual(2000);
  await page.goto(`/#/p/${id}`);
  await advancedMode(page);
  const list = page.getByRole("treegrid", { name: "Layers" });
  const rows = list.getByRole("row");
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });
  const drawn = () => rows.count();
  expect(await drawn()).toBeLessThan(120);

  // By keyboard to the end and back, and the row there works like any other.
  await rows.first().click();
  await page.keyboard.press("End");
  const last = list.getByText("Row 39.48", { exact: true });
  await expect(last).toBeInViewport();
  await expect(list.getByText("Row 39.47", { exact: true })).toBeInViewport();
  expect(await drawn()).toBeLessThan(120);
  await last.click();
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toHaveValue("Row 39.48");
  await page.screenshot({ path: "../../.tmp/look/layers-end.png" });

  // With the wheel.
  await list.hover();
  await page.mouse.wheel(0, -200_000);
  await expect(rows.first()).toBeInViewport();
  // The row with the focus stays in the page, or the keyboard would lose its place; no other does.
  await expect(list.getByText("Row 39.47", { exact: true })).toHaveCount(0);
  expect(await drawn()).toBeLessThan(120);
});
