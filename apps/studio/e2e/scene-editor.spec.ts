import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/** The 3D editor as somebody finds it who knows another one: nothing here was ever explained. */

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const field = (page: Page, name: string) =>
  inspector(page).getByRole("textbox", { name, exact: true });
const number = async (page: Page, name: string) => Number(await field(page, name).inputValue());
const row = (page: Page, name: string) =>
  inspector(page).getByRole("treeitem", { name, exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
const tools = (page: Page) => page.getByRole("toolbar", { name: "3D", exact: true });
const tool = (page: Page, name: string) => tools(page).getByRole("button", { name });

async function shot(page: Page, name: string) {
  if (!process.env.RUNE_SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.RUNE_SHOTS}/${name}.png` });
}
async function middleOf(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error("not on screen");
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
}
/** Where the picked object stands on screen. */
const picked = (page: Page) => middleOf(page.getByTestId("object-box"));

async function open3d(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("3D", { exact: true }).first().click();
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(tools(page)).toBeVisible({ timeout: 60_000 });
  // Picked by hand, as soon as there is something to hit.
  await expect(async () => {
    await page.mouse.click(...(await middleOf(page.getByTestId("stage"))));
    await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
}
async function add(page: Page, name: string, inside?: string) {
  await tool(page, "Add to scene").click();
  const item = page.getByRole("menuitem", { name, exact: true });
  if (!inside) return item.click();
  await item.press("ArrowRight");
  await page.getByRole("menuitem", { name: inside, exact: true }).click();
}

// Without a graphics card, as on GitHub, every 3D picture is drawn by the processor.
test.describe.configure({ timeout: 240_000 });

test("one click picks, a handle moves with numbers beside it, and it is one step", async ({
  page,
}) => {
  await open3d(page);
  await expect(row(page, "Box")).toHaveAttribute("aria-selected", "true");
  await expect(undo(page)).toBeDisabled();
  await shot(page, "picked");

  const b = await page.getByTestId("scene-move-x").boundingBox();
  if (!b) throw new Error("no arrow");
  const [x, y] = [b.x + b.width - 14, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 4, { steps: 6 });
  await expect(page.locator(".scene-live")).toHaveText(/^X \+\d/);
  await shot(page, "dragging");
  await page.mouse.up();
  await expect(page.locator(".scene-live")).toHaveCount(0);
  const moved = await number(page, "Box Position X");
  expect(moved).toBeGreaterThan(80);
  expect(await number(page, "Box Position Y")).toBe(0);
  expect(await number(page, "Box Position Z")).toBe(0);
  // The arrow stayed under the pointer.
  const after = await page.getByTestId("scene-move-x").boundingBox();
  expect(Math.abs((after?.x ?? 0) + (after?.width ?? 0) - 14 - (x + 90))).toBeLessThan(14);

  await page.keyboard.press("Control+z");
  await expect.poll(() => number(page, "Box Position X")).toBe(0);
  await expect(undo(page)).toBeDisabled();

  // Escape during a drag puts it back.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => number(page, "Box Position X")).toBe(0);

  // With Ctrl it goes in clear steps.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.down("Control");
  await page.mouse.move(x + 75, y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Control");
  const stepped = await number(page, "Box Position X");
  expect(stepped).toBeGreaterThan(0);
  expect(stepped % 10).toBe(0);
});

test("keys change the tool; turning and scaling change what they say", async ({ page }) => {
  await open3d(page);
  await page.keyboard.press("e");
  await expect(tool(page, "Rotate")).toHaveAttribute("aria-pressed", "true");
  const ring = page.getByTestId("scene-rotate-view");
  const b = await ring.boundingBox();
  const line = await ring.evaluate((p) => (p as unknown as SVGGraphicsElement).getBBox().width / 2);
  if (!b) throw new Error("no ring");
  const at = (degrees: number) => {
    const a = (degrees * Math.PI) / 180;
    return [
      b.x + b.width / 2 + line * Math.cos(a),
      b.y + b.height / 2 - line * Math.sin(a),
    ] as const;
  };
  await page.mouse.move(...at(30));
  await page.mouse.down();
  await page.keyboard.down("Shift");
  await page.mouse.move(...at(78), { steps: 8 });
  await expect(page.locator(".scene-live")).toHaveText("45°");
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.keyboard.press("Control+z");
  await expect.poll(() => number(page, "Box Rotation Y")).toBe(30);

  await page.keyboard.press("r");
  await expect(tool(page, "Scale")).toHaveAttribute("aria-pressed", "true");
  const [x, y] = await middleOf(page.getByTestId("scene-centre"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
  await page.mouse.up();
  const scaled = await number(page, "Box Scale X");
  expect(scaled).toBeGreaterThan(120);
  expect(await number(page, "Box Scale Z")).toBe(scaled);

  await page.keyboard.press("q");
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("scene-centre")).toHaveCount(0);
  // This one never moves anything.
  const p = await picked(page);
  await page.mouse.move(...p);
  await page.mouse.down();
  await page.mouse.move(p[0] + 60, p[1], { steps: 4 });
  await page.mouse.up();
  expect(await number(page, "Box Position X")).toBe(0);
});

test("the view turns, slides, comes nearer and finds back, and nothing is changed", async ({
  page,
}) => {
  await open3d(page);
  const stage = await middleOf(page.getByTestId("stage"));
  const start = await picked(page);
  const size = async () => (await page.getByTestId("object-box").boundingBox())?.width ?? 0;
  const before = await size();

  // The wheel comes nearer to what is under the pointer, which stays there.
  await page.mouse.move(...start);
  await page.mouse.wheel(0, -300);
  await expect.poll(size).toBeGreaterThan(before * 1.2);
  const [nx, ny] = await picked(page);
  expect(Math.hypot(nx - start[0], ny - start[1])).toBeLessThan(30);

  // The middle button slides with Shift, and turns without.
  const drag = async (dx: number, dy: number) => {
    await page.mouse.move(stage[0] + 120, stage[1] + 60);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(stage[0] + 120 + dx, stage[1] + 60 + dy, { steps: 6 });
    await page.mouse.up({ button: "middle" });
  };
  const from = await picked(page);
  await page.keyboard.down("Shift");
  await drag(80, 30);
  await page.keyboard.up("Shift");
  const slid = await picked(page);
  expect(slid[0] - from[0]).toBeGreaterThan(50);
  expect(slid[1] - from[1]).toBeGreaterThan(12);
  const arrow = await page.getByTestId("scene-move-x").boundingBox();
  await drag(120, 40);
  const turned = await picked(page);
  // The picked body stays where it is on screen.
  expect(Math.hypot(turned[0] - slid[0], turned[1] - slid[1])).toBeLessThan(30);
  expect((await page.getByTestId("scene-move-x").boundingBox())?.height).not.toBe(arrow?.height);
  await shot(page, "turned");

  await page.keyboard.press("f");
  await expect
    .poll(async () => {
      const [x, y] = await picked(page);
      return Math.hypot(x - stage[0], y - stage[1]);
    })
    .toBeLessThan(30);

  // From above, the upright arrow points at the eye and is not offered.
  await page.getByRole("button", { name: "Top view" }).click();
  await expect(page.getByTestId("scene-move-y")).toHaveCount(0);
  await expect(page.getByTestId("scene-move-z")).toHaveCount(1);
  await shot(page, "top");
  await page.getByRole("button", { name: "Front view" }).click();
  await expect(page.getByTestId("scene-move-z")).toHaveCount(0);
  await expect(page.getByTestId("scene-move-y")).toHaveCount(1);
  await expect(undo(page)).toBeDisabled();

  // Back to the camera and its picture.
  await page.getByRole("button", { name: "Free view" }).click();
  await expect(page.getByRole("button", { name: "Free view" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("new things stand beside each other, are copied beside themselves and picked together", async ({
  page,
}) => {
  await open3d(page);
  await add(page, "Sphere");
  await expect(row(page, "Sphere")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("object-box")).toBeVisible();
  // It stands on the same floor, clear of the box.
  expect(Math.abs(await number(page, "Sphere Position X"))).toBeGreaterThan(300);
  // One timeline layer, not a second scene.
  await expect(page.locator('[data-testid^="bar-"]')).toHaveCount(1);
  await shot(page, "sphere");

  const x = await number(page, "Sphere Position X");
  await page.keyboard.press("Control+d");
  await expect(row(page, "Sphere 2")).toHaveAttribute("aria-selected", "true");
  expect(await number(page, "Sphere 2 Position X")).toBeGreaterThan(x + 300);
  await page.keyboard.press("Delete");
  await expect(row(page, "Sphere 2")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(row(page, "Sphere 2")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(row(page, "Sphere 2")).toHaveCount(0);

  // A press on nothing lets go; the scene and its tools stay.
  const stage = await page.getByTestId("stage").boundingBox();
  if (!stage) throw new Error("no stage");
  const corner = [stage.x + 12, stage.y + stage.height - 12] as const;
  await page.mouse.click(...corner);
  await expect(page.getByTestId("object-box")).toHaveCount(0);
  await expect(tools(page)).toBeVisible();
  // A drag from nothing draws a frame around both.
  await page.mouse.move(...corner);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width - 60, stage.y + 60, { steps: 6 });
  await page.mouse.up();
  await expect(row(page, "Box")).toHaveAttribute("aria-selected", "true");
  await expect(row(page, "Sphere")).toHaveAttribute("aria-selected", "true");
  expect(await number(page, "Sphere Position Y")).toBe(0);

  // The colour is right there, without opening the material.
  await row(page, "Box").click();
  await expect(
    inspector(page).getByRole("region", { name: "Materials of object" }).getByText("Colour"),
  ).toBeVisible();
});

test("a light is aimed by its point, and the camera goes where one looks from", async ({
  page,
}) => {
  await open3d(page);
  await add(page, "Light", "Spot light");
  await expect(row(page, "Spot light")).toHaveAttribute("aria-selected", "true");
  const stage = await middleOf(page.getByTestId("stage"));
  const turn = await number(page, "Spot light Rotation Y");
  const [x, y] = await middleOf(page.getByTestId("scene-aim"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(stage[0] - 160, stage[1] + 110, { steps: 6 });
  await expect(page.locator(".scene-live")).toBeVisible();
  await shot(page, "aim");
  await page.mouse.up();
  await expect.poll(() => number(page, "Spot light Rotation Y")).not.toBe(turn);
  await page.keyboard.press("Control+z");
  await expect.poll(() => number(page, "Spot light Rotation Y")).toBe(turn);

  await row(page, "Box").click();
  await page.mouse.move(stage[0] + 150, stage[1] + 60);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(stage[0] + 60, stage[1] + 90, { steps: 6 });
  await page.mouse.up({ button: "middle" });
  const before = await picked(page);
  await page.getByRole("button", { name: "Set camera to view" }).click();
  await expect(page.getByRole("button", { name: "Free view" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  // The camera shows the same picture that was looked at.
  const after = await picked(page);
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(12);
});

test("a box is opened, a side is pulled out by its arrow, and Done leaves", async ({ page }) => {
  await open3d(page);
  await tool(page, "Edit shape").click();
  const mesh = page.getByRole("toolbar", { name: "Mesh" });
  await expect(mesh).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("mesh-stage")).toBeVisible();
  // A side is one face, although the edges of a new box are round.
  await expect(page.getByTestId("mesh-count")).toHaveText("0 of 6 faces");
  const [x, y] = await middleOf(page.getByTestId("mesh-stage"));
  await page.mouse.click(x + 30, y);
  await expect(page.getByTestId("mesh-count")).toHaveText("1 of 6 faces");
  await mesh.getByRole("button", { name: "Extrude" }).click();
  const arrow = await page.getByTestId("mesh-extrude").boundingBox();
  if (!arrow) throw new Error("no arrow");
  await shot(page, "extrude");
  const [ax, ay] = [arrow.x + arrow.width / 2, arrow.y + arrow.height / 2];
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax + 40, ay + 60, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("mesh-count")).toHaveText("1 of 10 faces");
  await mesh.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("mesh-stage")).toHaveCount(0);
  await expect(page.getByTestId("object-box")).toBeVisible();
  await expect(tools(page)).toBeVisible();
});
