import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

/** Building a 3D title by hand: on the stage, in the inspector and in the timeline. */

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const field = (page: Page, name: string) =>
  inspector(page).getByRole("textbox", { name, exact: true });
const number = async (page: Page, name: string) => Number(await field(page, name).inputValue());
const shot = (page: Page, name: string) =>
  process.env.RUNE_SHOTS
    ? page.screenshot({ path: `${process.env.RUNE_SHOTS}/${name}.png` })
    : null;

async function dragBy(page: Page, target: Locator, dx: number, dy: number, at = 0.5) {
  const b = (await target.boundingBox()) as { x: number; y: number; width: number; height: number };
  const [x, y] = [b.x + b.width * at, b.y + b.height * at];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

async function add(page: Page, ...path: string[]) {
  await page.getByRole("button", { name: "Add layer" }).click();
  for (const name of path) await page.getByRole("menuitem", { name, exact: true }).click();
}

async function start(page: Page) {
  await createProject(page, "Solid");
  await page.getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await add(page, "3D text");
  await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 20_000 });
}

// Without a graphics card, as on GitHub, every 3D picture is drawn by the processor.
test.describe.configure({ timeout: 180_000 });

test("a 3D title is moved, turned and scaled by its handles", async ({ page }) => {
  await start(page);
  await page.waitForTimeout(1500);
  await shot(page, "title");
  const before = [await number(page, "Text Position X"), await number(page, "Text Position Y")];

  await dragBy(page, page.getByTestId("scene-move-x"), 60, 0);
  await expect.poll(() => number(page, "Text Position X")).toBeGreaterThan((before[0] ?? 0) + 40);
  // One arrow changes one value.
  expect(await number(page, "Text Position Y")).toBe(before[1]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => number(page, "Text Position X")).toBe(before[0]);

  await page.keyboard.press("e");
  const ring = (await page.getByTestId("scene-rotate-z").boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  // From an eighth of the ring to its top, away from where the other rings cross it. The box has
  // the reach of the ring around it.
  const line = await page
    .getByTestId("scene-rotate-z")
    .evaluate((path) => (path as unknown as SVGPathElement).getBBox().width / 2);
  const middle = [ring.x + ring.width / 2, ring.y + ring.width / 2] as const;
  const at = (degrees: number) => {
    const a = (degrees * Math.PI) / 180;
    return [middle[0] + line * Math.cos(a), middle[1] - line * Math.sin(a)] as const;
  };
  await page.mouse.move(...at(45));
  await shot(page, "rings");
  await page.mouse.down();
  await page.mouse.move(...at(75), { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => number(page, "Text Rotation Z")).toBeGreaterThan(10);
  expect(await number(page, "Text Rotation Y")).toBe(0);
  await page.keyboard.press("ControlOrMeta+z");

  await page.keyboard.press("y");
  await dragBy(page, page.getByTestId("scene-scale-x"), 38, 0);
  await expect.poll(() => number(page, "Text Scale X")).toBeGreaterThan(130);
});

test("objects are picked on the stage, animated and seen from elsewhere", async ({ page }) => {
  await start(page);
  await add(page, "3D shape", "Sphere");
  const tree = inspector(page).getByRole("treeitem");
  await expect(tree.filter({ hasText: "Sphere" })).toHaveAttribute("aria-selected", "true");
  // Up and to the side, so that both can be hit.
  await field(page, "Sphere Position X").fill("420");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  await shot(page, "sphere");
  const canvas = page.getByRole("img", { name: / preview$/ });
  const b = (await canvas.boundingBox()) as { x: number; y: number; width: number; height: number };
  const box = (await page.getByTestId("object-box").boundingBox()) as typeof b;
  await page.mouse.click(b.x + 6, b.y + 6);
  await expect(page.getByTestId("object-box")).toHaveCount(0);
  await page.mouse.click(box.x + box.width / 2 + 25, box.y + box.height / 2 + 20);
  await expect(tree.filter({ hasText: "Sphere" })).toHaveAttribute("aria-selected", "true");

  // Two keys make it move; the way shows on the stage.
  await inspector(page).getByRole("button", { name: "Animate Sphere Position" }).click();
  await page.keyboard.press("End");
  await dragBy(page, page.getByTestId("scene-move-y"), 0, -80);
  await expect(
    page.locator(".comp-overlay .ov-path, .comp-overlay .ov-motion").first(),
  ).toBeVisible();
  await shot(page, "path");

  // Walking around changes nothing in the project until the camera is put there.
  await page.keyboard.down("Alt");
  await page.mouse.move(b.x + 40, b.y + 40);
  await page.mouse.down();
  await page.mouse.move(b.x + 160, b.y + 90, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(page.getByRole("button", { name: "Free view" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.waitForTimeout(1200);
  await shot(page, "free");
  await page.getByRole("button", { name: "Set camera to view" }).click();
  await expect(page.getByRole("button", { name: "Free view" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.waitForTimeout(1200);
  await shot(page, "camera");

  // Delete is about the object, not its layer.
  await page.keyboard.press("Delete");
  await expect(tree.filter({ hasText: "Sphere" })).toHaveCount(0);
  await expect(tree.filter({ hasText: "Text" })).toHaveCount(1);
});

test("3D presets show what they do, apply, and are exported as a picture", async ({ page }) => {
  await start(page);
  await page.getByRole("radio", { name: "Presets" }).click({ force: true });
  const presets = page.getByRole("complementary", { name: "Presets" });
  for (const name of ["3D in", "Camera", "Lighting", "Material"]) {
    await expect(presets.getByRole("region", { name })).toBeAttached();
  }
  await expect(presets.locator("canvas[data-drawn]").first()).toBeAttached({ timeout: 20_000 });
  const problem = presets.getByRole("alert");
  for (const name of ["Black and gold", "Edge light", "Letters turn", "Arc"]) {
    await presets.getByRole("button", { name, exact: true }).click();
    await expect(problem).toHaveCount(0);
  }
  await page.waitForTimeout(6000);
  await shot(page, "presets");
  await page.getByRole("combobox", { name: "Category" }).selectOption("scene-set");
  await page.waitForTimeout(6000);
  await shot(page, "sets");
  await page.getByRole("combobox", { name: "Category" }).selectOption("scene-finish");
  await page.waitForTimeout(7000);
  await shot(page, "finishes");
  await page.keyboard.press("End");
  await page.waitForTimeout(2500);
  await shot(page, "end");
});
