import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

/** Shaping a body by its points, edges and faces, and changing it with modifiers. */

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const field = (page: Page, name: string) =>
  inspector(page).getByRole("textbox", { name, exact: true });
/** Pictures to look at: both themes, a usual window and a small one. */
async function shot(page: Page, name: string) {
  if (!process.env.RUNE_SHOTS) return;
  const before = page.viewportSize() ?? { width: 1440, height: 900 };
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const t of ["light", "dark"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, t);
    for (const width of [1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.RUNE_SHOTS}/${name}-${t}-${width}.png` });
    }
  }
  await page.evaluate((v) => {
    if (v) document.documentElement.dataset.theme = v;
    else delete document.documentElement.dataset.theme;
  }, theme);
  await page.setViewportSize(before);
  await page.waitForTimeout(400);
}

async function start(page: Page) {
  await createProject(page, "Mesh");
  await page.getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "3D shape", exact: true }).click();
  await page.getByRole("menuitem", { name: "Box", exact: true }).click();
  // The first 3D scene of a run waits for its code and, without a graphics card, for its programs.
  await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
}
async function edit(page: Page) {
  await inspector(page).getByRole("button", { name: "Convert to mesh" }).click();
  await expect(page.getByTestId("mesh-stage")).toBeVisible({ timeout: 20_000 });
}
const count = (page: Page) => page.getByTestId("mesh-count");
async function middle(page: Page) {
  const b = await page.getByTestId("mesh-stage").boundingBox();
  if (!b) throw new Error("no stage");
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
}

// Without a graphics card, as on GitHub, every 3D picture is drawn by the processor.
test.describe.configure({ timeout: 180_000 });

test("a box is converted, picked, extruded, given exact values and undone", async ({ page }) => {
  await start(page);
  // A new box has round edges, which are faces too.
  await field(page, "Box Roundness").fill("0");
  await page.keyboard.press("Enter");
  await edit(page);
  const [x, y] = await middle(page);

  await page.keyboard.press("3");
  await page.mouse.click(x, y);
  await expect(count(page)).toHaveText("1 of 6 faces");
  await shot(page, "mesh-face");

  await page.keyboard.press("x");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y - 60, { steps: 6 });
  await page.mouse.up();
  await expect(count(page)).toHaveText("1 of 10 faces");
  // The drag's number can be made exact, and that is still the same step.
  await field(page, "Extrude distance").fill("50");
  await page.keyboard.press("Enter");
  await expect(field(page, "Extrude distance")).toHaveValue("50");
  await shot(page, "mesh-extrude");
  // Inside the field, undo is about what was typed there.
  await field(page, "Extrude distance").blur();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(count(page)).toHaveText("1 of 6 faces");
  await page.keyboard.press("ControlOrMeta+y");
  await expect(count(page)).toHaveText("1 of 10 faces");

  await page.keyboard.press("2");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("b");
  // The section of the same name holds the button.
  await inspector(page).getByRole("button", { name: "Bevel", exact: true }).last().click();
  await shot(page, "mesh-bevel");
  await page.keyboard.press("ControlOrMeta+z");

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mesh-stage")).toHaveCount(0);
  await expect(page.getByTestId("object-box")).toBeVisible();

  // Stored: the shape is there after opening the project again.
  await page.waitForTimeout(1500);
  await page.reload();
  // A project opens on its first page.
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await page.getByTestId("bar-Box").click({ timeout: 30_000 });
  await page.getByRole("treeitem", { name: /Box/ }).first().click();
  await inspector(page).getByRole("button", { name: "Edit mesh" }).click();
  await page.keyboard.press("3");
  await expect(count(page)).toHaveText(/ 10 faces$/, { timeout: 20_000 });
});

test("modifiers are added, cut with another body, and applied", async ({ page }) => {
  await start(page);
  const add = async (name: string) => {
    await inspector(page).getByRole("button", { name: "Add modifier" }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await add("Bevel");
  await expect(field(page, "Bevel segments")).toBeVisible();
  await add("Twist");
  await add("Subdivide");
  await page.waitForTimeout(1000);
  await shot(page, "modifiers");
  await inspector(page).getByRole("button", { name: "Delete Twist" }).click();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "3D shape", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sphere", exact: true }).click();
  await add("Boolean");
  await expect(inspector(page).getByRole("combobox", { name: "Boolean object" })).not.toHaveValue(
    "",
  );
  await page.waitForTimeout(3000);
  await expect(inspector(page).getByText("not available here")).toHaveCount(0);
  await shot(page, "boolean");
  await inspector(page).getByRole("button", { name: "Apply modifiers" }).click();
  await expect(inspector(page).getByRole("button", { name: "Edit mesh" })).toBeVisible();
});

test("a mesh is laid flat, seen, and its pieces are moved", async ({ page }) => {
  await start(page);
  await edit(page);
  await inspector(page).getByRole("button", { name: "Unwrap", exact: true }).click();
  await expect(page.getByTestId("unwrap-result")).toHaveText(/pieces?, stretched/, {
    timeout: 60_000,
  });
  const view = page.getByTestId("mesh-layout");
  await expect(view).toBeVisible();
  await shot(page, "layout");
  const b = await view.boundingBox();
  if (!b) throw new Error("no layout");
  const read = () => view.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const before = await read();
  // Whichever piece lies there: somewhere in the lower left a packed one always does.
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.6, { steps: 6 });
  await page.mouse.up();
  const moved = await read();
  expect(moved).not.toBe(before);
  await shot(page, "layout-moved");
  await page.keyboard.press("ControlOrMeta+z");
  await inspector(page).getByRole("button", { name: "Pack", exact: true }).click();
  await expect(view).toBeVisible();
});

test("a body falls, and its way is keyframes that undo takes back", async ({ page }) => {
  await start(page);
  await inspector(page).getByRole("button", { name: "Physics", exact: true }).click();
  await inspector(page).getByRole("combobox", { name: "Body", exact: true }).selectOption("Falls");
  const y = field(page, "Box Position Y");
  await y.fill("300");
  await page.keyboard.press("Enter");
  await shot(page, "physics");
  await inspector(page).getByRole("button", { name: "Simulate from playhead" }).click();
  await expect(
    inspector(page).getByRole("button", { name: "Animate Box Position", pressed: true }),
  ).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("End");
  await expect
    .poll(async () => Number(await y.inputValue()), { timeout: 30_000 })
    .toBeLessThan(290);
  await shot(page, "physics-end");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => Number(await y.inputValue())).toBe(300);
});

test("a picture is exported with ray tracing, and can be stopped", async ({ page }) => {
  // Without a graphics card the light program alone takes over a minute to build, twice here.
  test.setTimeout(720_000);
  await page.addInitScript(() => {
    // Without the system's save dialog, files arrive as downloads.
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await start(page);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: "Still frame" });
  await expect(dialog.getByRole("combobox", { name: "Format" })).toHaveValue("png");
  await dialog.getByRole("combobox", { name: "Size" }).selectOption({ index: 0 });
  await dialog.getByRole("checkbox", { name: "Ray tracing" }).check();
  await dialog.getByRole("combobox", { name: "Ray tracing quality" }).selectOption("master");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: /^Exports:/ }).click();
  const list = page.getByRole("dialog", { name: "Exports" });
  // Said at once; the picture itself comes with the first rays.
  await expect(list.getByRole("progressbar", { name: /^Export of / })).toBeVisible();
  await expect(list.getByRole("img", { name: "Picture so far" })).toBeVisible({
    timeout: 240_000,
  });
  await page.waitForTimeout(4000);
  await shot(page, "rays");
  await list.getByRole("button", { name: "Cancel export" }).click();
  await expect(list).toHaveCount(0);
  // The dialog comes back as it was left.
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Export as" })).toHaveValue("picture");
  await dialog.getByRole("combobox", { name: "Ray tracing quality" }).selectOption("standard");
  const saved = page.waitForEvent("download", { timeout: 400_000 });
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const path = await (await saved).path();
  expect(path).toBeTruthy();
});
