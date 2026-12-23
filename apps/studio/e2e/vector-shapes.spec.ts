import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, undo } from "./helpers.ts";

test.describe.configure({ timeout: 90_000 });

const SHOTS = "../../.tmp/vector";
const theme = (page: Page) =>
  page
    .getByRole("button", { name: /Switch to light|Light theme|theme/i })
    .first()
    .click();

async function addShape(page: Page, search: string, name: string) {
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.getByRole("searchbox", { name: "Search shapes and icons" }).fill(search);
  await page.getByRole("button", { name, exact: true }).first().click();
  await expect(canvas(page).locator(".rv svg")).toBeVisible();
  await canvas(page).locator(".rv").first().click();
}
const amount = (page: Page, name: string) => page.getByRole("textbox", { name: `${name} value` });

test("a star keeps its numbers: guided looks, exact fields, line and repeat", async ({ page }) => {
  await createProject(page, "Shapes");
  await addShape(page, "star", "Star shape");
  const path = canvas(page).locator(".rv svg path").first();
  const before = await path.getAttribute("d");
  const looks = page.getByRole("radiogroup", { name: "Shape looks" });
  await looks.getByRole("radio", { name: "Flower" }).click();
  await expect(path).not.toHaveAttribute("d", before!);
  await expect(looks.getByRole("radio", { name: "Flower" })).toBeChecked();
  await page
    .getByRole("radiogroup", { name: "Line looks" })
    .getByRole("radio", { name: "Dashed" })
    .click();
  await expect(path).toHaveAttribute("stroke-dasharray", /\d/);
  await page.getByRole("region", { name: "Shape", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/guided-light.png` });
  await theme(page);
  await page.screenshot({ path: `${SHOTS}/guided-dark.png` });
  await theme(page);

  await advancedMode(page);
  const flower = await path.getAttribute("d");
  await amount(page, "Points").fill("7");
  await expect(path).not.toHaveAttribute("d", flower!);
  await undo(page);
  await expect(path).toHaveAttribute("d", flower!);
  await page.locator(".ct-head").getByRole("button", { name: "Repeat", exact: true }).click();
  await page.getByRole("radio", { name: "Around a centre" }).click();
  const copies = canvas(page).locator(".rv svg > g > g");
  await expect(copies).toHaveCount(8);
  await amount(page, "Copies").fill("12");
  await expect(copies).toHaveCount(12);
  await page.getByRole("region", { name: "Star" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/advanced-light.png` });
  await theme(page);
  await page.getByRole("radiogroup", { name: "Repeat" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/advanced-dark.png` });
});

test("points: several at once, bend, round, cut and combine with a preview", async ({ page }) => {
  await createProject(page, "Points");
  await addShape(page, "rectangle", "Rectangle shape");
  await canvas(page).locator(".rv").dblclick();
  const editor = page.getByTestId("vector-editor");
  const surface = editor.getByRole("application");
  const layers = editor.getByRole("region", { name: "Shape layers" }).getByRole("listitem");
  await expect(layers).toHaveCount(1);
  await expect(layers.first()).toContainText("Rectangle");
  await editor.getByRole("radio", { name: "Edit points (A)" }).click();
  const points = editor.getByRole("button", { name: /^Point \d of / });
  await expect(points).toHaveCount(4);
  await page.screenshot({ path: `${SHOTS}/points-light.png` });

  // Two points move together, in one step.
  const centre = async (i: number) => {
    const b = (await points.nth(i).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  const [ax, ay] = await centre(0);
  const [bx, by] = await centre(1);
  await page.mouse.click(ax, ay);
  await page.keyboard.down("Shift");
  await page.mouse.click(bx, by);
  await page.keyboard.up("Shift");
  await expect(editor.getByRole("region", { name: "2 points" })).toBeVisible();
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax, ay - 40, { steps: 6 });
  await page.mouse.up();
  expect((await centre(0))[1]).toBeLessThan(ay - 25);
  expect((await centre(1))[1]).toBeLessThan(by - 25);
  await undo(page);
  expect(Math.abs((await centre(1))[1] - by)).toBeLessThan(2);

  // Dragging an edge bends it.
  const [cx, cy] = await centre(2);
  const [dx, dy] = await centre(3);
  const shape = surface.locator("[data-vid] > path").last();
  await page.mouse.move((cx + dx) / 2, (cy + dy) / 2);
  await page.mouse.down();
  await page.mouse.move((cx + dx) / 2, (cy + dy) / 2 + 50, { steps: 6 });
  await page.mouse.up();
  await expect(shape).toHaveAttribute("d", /C/);

  // Corner rounding is a slider that starts from the sharp corner every time.
  await page.mouse.click(...(await centre(0)));
  await amount(page, "Corner radius").fill("8");
  await expect(points).toHaveCount(5);
  await amount(page, "Corner radius").fill("0");
  await expect(points).toHaveCount(4);
  await amount(page, "Corner radius").fill("12");
  await expect(points).toHaveCount(5);

  // A circle over it; the union is shown before it is made and can be opened afterwards.
  await editor.getByRole("radio", { name: "Ellipse (O)" }).click();
  await page.mouse.move(bx - 40, by - 40);
  await page.mouse.down();
  await page.mouse.move(bx + 60, by + 60, { steps: 5 });
  await page.mouse.up();
  await expect(layers).toHaveCount(2);
  await surface.press("Control+a");
  await editor.getByRole("button", { name: "Subtract" }).hover();
  await expect(surface.locator("[data-vid]")).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/combine-preview.png` });
  await page.mouse.move(bx, by + 200);
  await expect(surface.locator("[data-vid]")).toHaveCount(2);
  await editor.getByRole("button", { name: "Union" }).click();
  await expect(layers).toHaveCount(1);
  await expect(layers.first()).toContainText("Union");
  const joined = await surface.locator("[data-vid] > path").last().getAttribute("d");
  await editor.getByRole("button", { name: "Shapes in Union" }).click();
  await expect(layers).toHaveCount(3);
  await layers.nth(1).getByRole("button", { name: "Ellipse", exact: true }).click();
  await surface.press("Shift+ArrowRight");
  await expect(surface.locator("[data-vid] > path").nth(1)).not.toHaveAttribute("d", joined!);
  await page.screenshot({ path: `${SHOTS}/combined-inside.png` });
  await theme(page);
  await page.screenshot({ path: `${SHOTS}/combined-dark.png` });
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(canvas(page).locator(".rv svg path")).toHaveCount(1);
});

test("the library finds by meaning, is dragged onto the page and makes a pattern", async ({
  page,
}) => {
  await createProject(page, "Library");
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/library-light.png` });
  await page.getByRole("searchbox", { name: "Search shapes and icons" }).fill("purchase");
  const cart = page.getByRole("button", { name: "shopping-cart icon" });
  await expect(cart).toBeVisible();
  await amount(page, "Icon line").fill("3");
  const from = (await cart.boundingBox())!;
  const frame = (await page.locator('iframe[title="Page preview"]').boundingBox())!;
  const target = { x: frame.x + frame.width / 2, y: frame.y + 120 };
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.screenshot({ path: `${SHOTS}/library-drag.png` });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const icon = canvas(page).locator(".rv svg path");
  await expect(icon).toHaveAttribute("stroke-width", "3");
  await undo(page);
  await expect(icon).toHaveCount(0);

  await addShape(page, "heart", "Heart shape");
  await page.getByRole("button", { name: "Make pattern" }).click();
  await expect(page.getByTestId("pattern-preview")).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/pattern-light.png` });
  await page.getByRole("button", { name: /^Fill (section|frame)$/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(canvas(page).locator("section").first()).toHaveCSS("background-image", /blob:/);
  await page.screenshot({ path: `${SHOTS}/pattern-filled.png` });
});
