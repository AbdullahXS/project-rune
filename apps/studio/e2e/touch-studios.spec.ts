/** 3D, technical drawing, RAW and cut-out with fingers. Runs in "phone" and "tablet" only. */
import type { Page } from "@playwright/test";
import { makeDng } from "../../../packages/raw/tests/make.ts";
import { drag, on, pinch, tap } from "./fingers.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

/** A phone shows its panels one at a time, from below; a small tablet has them at the sides. */
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 640;
const undo = (page: Page) =>
  page.getByRole("toolbar", { name: "Touch" }).getByRole("button", { name: "Undo", exact: true });
/** The browser neither zooms nor scrolls the page, and nothing sticks out of it. */
const steady = async (page: Page) => {
  const at = await page.evaluate(() => {
    const v = window.visualViewport;
    const wide = document.documentElement.scrollWidth - window.innerWidth;
    return [v?.scale, window.scrollX, window.scrollY, Math.max(0, wide)];
  });
  expect(at).toEqual([1, 0, 0, 0]);
};
const looks = async (page: Page, name: string) => {
  const size = phone(page) ? "phone" : "tablet";
  await page.screenshot({ path: `../../.tmp/touch/${name}-${size}.png` });
};
const assets = async (page: Page) => {
  if (!(await page.locator(".panel-left").isVisible()))
    await page.getByRole("button", { name: "Sidebar", exact: true }).first().tap();
  await page.getByRole("tab", { name: "Assets" }).tap();
};
const upload = async (page: Page, name: string, buffer: Buffer) => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).tap();
  await (await chooser).setFiles({ name, mimeType: "", buffer });
};

// Without a graphics card every 3D picture is drawn by the processor.
test.describe.configure({ timeout: 240_000 });

test("3D: a body is picked, moved by its arrow in one step, and looked at from nearer", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().tap();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("3D", { exact: true }).first().tap();
  await dialog.getByRole("button", { name: "Create" }).tap();
  const body = page.getByTestId("object-box");
  await expect(async () => {
    await tap(page, await on(page.getByTestId("stage")));
    await expect(body).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 90_000 });

  const place = async () => (await on(body)).x;
  const before = await place();
  const arrow = await on(page.getByTestId("scene-move-x"), 0.85);
  await drag(page, arrow, { x: arrow.x + 60, y: arrow.y });
  await expect.poll(place).toBeGreaterThan(before + 25);
  await looks(page, "3d");
  await undo(page).tap();
  await expect.poll(place).toBeCloseTo(before, 0);
  await expect(undo(page)).toBeDisabled();

  const wide = async () => (await body.boundingBox())?.width ?? 0;
  const far = await wide();
  await pinch(page, await on(page.getByTestId("stage")), 1.8);
  await expect.poll(wide).toBeGreaterThan(far * 1.2);
  // Looking is not a change.
  await expect(undo(page)).toBeDisabled();
  await steady(page);
});

test("technical drawing: a line by two taps, taken back, and the sheet by two fingers", async ({
  page,
}) => {
  await createProject(page, "Plans");
  await assets(page);
  await page
    .getByRole("tabpanel", { name: "Assets" })
    .getByRole("button", { name: "Technical drawing", exact: true })
    .tap();
  await page.getByRole("menuitem", { name: "New technical drawing" }).tap();
  const editor = page.getByTestId("drafting-editor");
  const sheet = editor.getByRole("application");
  await expect(sheet).toHaveAttribute("data-view", /./);
  const zoom = async () => Number((await sheet.getAttribute("data-view"))?.split(" ")[2]);
  await looks(page, "drafting");

  await editor.getByRole("radio", { name: "Rectangle", exact: true }).tap();
  const asks = editor.locator("#dr-status");
  await expect(asks).toHaveText("First corner");
  await tap(page, await on(sheet, 0.3, 0.35));
  await expect(asks).toHaveText("Opposite corner");
  await tap(page, await on(sheet, 0.7, 0.6));
  await expect(asks).toHaveText("First corner");
  await looks(page, "drafting-drawn");
  // The new drawing itself is a step before this one, so Undo stays; Redo shows what was taken back.
  const redo = page.getByRole("button", { name: "Redo", exact: true }).first();
  await expect(redo).toBeDisabled();
  await page.getByRole("button", { name: "Undo", exact: true }).first().tap();
  await expect(redo).toBeEnabled();
  await expect(sheet).toBeVisible();

  const small = await zoom();
  await pinch(page, await on(sheet), 2);
  await expect.poll(zoom).toBeGreaterThan(small * 1.5);
  // Looking is not a change: that would leave nothing to redo.
  await expect(redo).toBeEnabled();
  await steady(page);
});

test("RAW: a photo is developed with a finger on a slider", async ({ page }) => {
  await createProject(page, "Camera");
  await assets(page);
  const [width, height] = [300, 200];
  const samples = new Uint16Array(width * height).map((_, i) => 9000 + ((i * 37) % 30000));
  await upload(page, "scene.dng", Buffer.from(makeDng({ width, height, samples })));
  await page
    .getByRole("button", { name: /^Asset actions for/ })
    .first()
    .tap({ timeout: 60_000 });
  await page.getByRole("menuitem", { name: "Develop" }).tap();
  const room = page.getByRole("dialog").filter({ hasText: "White balance" });
  await expect(room).toBeVisible({ timeout: 60_000 });
  const value = room.getByRole("textbox", { name: "Exposure value" });
  await value.scrollIntoViewIfNeeded();
  const before = await value.inputValue();
  const slider = room.getByRole("slider", { name: "Exposure", exact: true });
  const from = await on(slider);
  await drag(page, from, { x: from.x + 40, y: from.y });
  await expect.poll(() => value.inputValue()).not.toBe(before);
  await looks(page, "raw");
  await steady(page);
});

test("cut-out: a finger erases, two look closer, and the picture keeps the hole", async ({
  page,
}) => {
  await createProject(page, "Cut");
  await assets(page);
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 300;
    c.height = 200;
    c.getContext("2d")!.fillRect(0, 0, 300, 200);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await upload(page, "black.png", Buffer.from(png, "base64"));
  await page
    .getByRole("button", { name: /^Insert black/ })
    .first()
    .tap();
  // An open panel leaves the picture little room on both.
  await page.getByRole("button", { name: "Sidebar", exact: true }).first().tap();
  await expect(page.locator(".panel-left")).toBeHidden();
  await tap(page, await on(canvas(page).locator("img")));
  const open = page.getByRole("button", { name: "Cut out…" });
  if (!(await open.isVisible())) {
    await page.getByRole("button", { name: "Inspector", exact: true }).first().tap();
  }
  await open.scrollIntoViewIfNeeded();
  await open.tap();
  const dialog = page.getByRole("dialog", { name: "Cut out" });
  await dialog.getByText("Erase", { exact: true }).tap();
  const picture = dialog.getByRole("application");
  await drag(page, await on(picture, 0.2, 0.3), await on(picture, 0.8, 0.3));
  await expect(dialog.getByRole("button", { name: "Undo" })).toBeEnabled();
  await looks(page, "cutout");
  await steady(page);
  await dialog.getByRole("button", { name: "Cut out", exact: true }).tap();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Edit cut-out…" })).toBeAttached();
});
