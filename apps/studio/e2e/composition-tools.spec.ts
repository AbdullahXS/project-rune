import { writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import type { Composition, RuneDocument } from "@rune/document";
import { haloFilm } from "../../../packages/render/samples/halo.ts";
import { packRune } from "../src/features/rune-file.ts";
import { expect, test } from "./fixtures.ts";
import { createProject, waitSaved } from "./helpers.ts";

/** What a hand does on the stage, in the timeline and in the curve editor. */

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const field = (page: Page, name: string) =>
  inspector(page).getByRole("textbox", { name, exact: true });
const number = async (page: Page, name: string) => Number(await field(page, name).inputValue());

async function storedComp(page: Page): Promise<Composition> {
  await waitSaved(page);
  const docs = await page.evaluate(async () => {
    const names = await indexedDB.databases();
    for (const { name } of names) {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open(name as string);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      if (!db.objectStoreNames.contains("documents")) continue;
      return new Promise<unknown[]>((ok) => {
        const r = db.transaction("documents").objectStore("documents").getAll();
        r.onsuccess = () => ok(r.result);
      });
    }
    return [];
  });
  const comps = (docs[0] as RuneDocument).compositions ?? {};
  return Object.values(comps)[0] as Composition;
}

async function dragBy(page: Page, target: Locator, dx: number, dy: number) {
  const b = (await target.boundingBox()) as { x: number; y: number; width: number; height: number };
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

async function newComposition(page: Page, layers: string[]) {
  await createProject(page, "Motion");
  await page.getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  for (const layer of layers) {
    await page.getByRole("button", { name: "Add layer" }).click();
    await page.getByRole("menuitem", { name: layer, exact: true }).click();
  }
}

test("stage handles change the layer, each as one step", async ({ page }) => {
  await newComposition(page, ["Rectangle"]);
  await expect(page.getByTestId("handle-rotate")).toBeVisible();

  await dragBy(page, page.getByTestId("handle-scale-1-1"), 60, 0);
  expect(await number(page, "Scale X")).toBeGreaterThan(105);
  await page.keyboard.press("Control+z");
  await expect(field(page, "Scale X")).toHaveValue("100");

  await dragBy(page, page.getByTestId("handle-rotate"), 80, 30);
  expect(Math.abs(await number(page, "Rotation"))).toBeGreaterThan(5);
  await page.keyboard.press("Control+z");
  await expect(field(page, "Rotation")).toHaveValue("0");

  // Moving the anchor leaves the picture where it is.
  const outline = page.getByTestId("selection-outline");
  const before = await outline.getAttribute("points");
  await dragBy(page, page.getByTestId("handle-anchor"), 25, 17);
  expect(await number(page, "Anchor X")).toBeGreaterThan(10);
  const rounded = (s: string | null) => (s ?? "").split(/[ ,]/).map((n) => Math.round(Number(n)));
  expect(rounded(await outline.getAttribute("points"))).toEqual(rounded(before));
  await page.keyboard.press("Control+z");
  await expect(field(page, "Anchor X")).toHaveValue("0");
  await expect(field(page, "Position X")).toHaveValue("960");

  // A layer flattened to nothing can still be picked up again.
  await field(page, "Scale X").fill("0");
  await field(page, "Scale X").press("Enter");
  await dragBy(page, page.getByTestId("handle-scale-1-1"), 50, 50);
  expect(Math.abs(await number(page, "Scale X"))).toBeGreaterThan(1);
});

test("masks, motion path and curves are shaped by hand", async ({ page }) => {
  await newComposition(page, ["Rectangle"]);
  await page.getByRole("button", { name: "Add mask" }).click();
  await page.getByRole("menuitem", { name: "Ellipse", exact: true }).click();
  // A new mask opens for editing by itself.
  await expect(page.getByTestId("vertex-1")).toBeVisible();
  await dragBy(page, page.getByTestId("vertex-1"), 40, 10);
  let layer = Object.values((await storedComp(page)).layers)[0];
  const moved = layer?.masks[0]?.path.v.points[1]?.p as [number, number];
  expect(moved[1]).toBeGreaterThan(5);
  await page.keyboard.press("Escape");

  await inspector(page).getByRole("button", { name: "Animate Position" }).click();
  const time = page.getByRole("textbox", { name: "Current time" });
  await time.fill("1s");
  await time.press("Enter");
  await field(page, "Position X").fill("1400");
  await field(page, "Position X").press("Enter");
  // Short, so that the handle does not land on the one that scales the layer.
  await page.keyboard.down("Alt");
  await dragBy(page, page.getByTestId("path-key-1"), 0, -36);
  await page.keyboard.up("Alt");
  await expect(page.getByTestId("tangent-in-1")).toBeVisible();
  await dragBy(page, page.getByTestId("tangent-in-1"), -30, 20);
  layer = Object.values((await storedComp(page)).layers)[0];
  const key = layer?.transform.position.keys?.[1] as { pathIn?: number[] };
  expect(key.pathIn?.every((n) => Number.isFinite(n) && n !== 0)).toBe(true);

  await page.getByRole("button", { name: "Curve editor" }).click();
  await dragBy(page, page.getByTestId("curve-key-1-0"), -80, 0);
  layer = Object.values((await storedComp(page)).layers)[0];
  expect(layer?.transform.position.keys?.[1]?.t).toBeLessThan(0.95);
  await page.getByTestId("curve-key-1-0").click();
  await dragBy(page, page.getByTestId("curve-in-1-0"), -40, 0);
  layer = Object.values((await storedComp(page)).layers)[0];
  expect(layer?.transform.position.keys?.[1]).toHaveProperty("in");
});

test("layers are stacked, linked and matted in the timeline", async ({ page }) => {
  await newComposition(page, ["Rectangle", "Ellipse", "Star"]);
  const order = async () => {
    const comp = await storedComp(page);
    return comp.layerOrder.map((id) => comp.layers[id]?.name);
  };
  expect(await order()).toEqual(["Rectangle", "Ellipse", "Star"]);
  await dragBy(page, page.locator(".tl-name", { hasText: "Star" }), 0, 60);
  await expect.poll(order).toEqual(["Star", "Rectangle", "Ellipse"]);
  await page.getByRole("combobox", { name: "Rectangle parent" }).selectOption({ label: "Ellipse" });
  await page
    .getByRole("combobox", { name: "Rectangle blend mode" })
    .selectOption({ label: "Screen" });
  const comp = await storedComp(page);
  const by = (name: string) => Object.values(comp.layers).find((l) => l.name === name);
  expect(by("Rectangle")).toMatchObject({ parentId: by("Ellipse")?.id, blend: "screen" });

  // A box over the open rows picks keys.
  await page.locator(".tl-name", { hasText: "Ellipse" }).click();
  await inspector(page).getByRole("button", { name: "Animate Opacity" }).click();
  await page.keyboard.press("u");
  const key = page.getByRole("button", { name: /Ellipse Opacity keyframe/ });
  const b = (await key.boundingBox()) as { x: number; y: number; width: number; height: number };
  await page.mouse.move(b.x + 90, b.y + b.height + 6);
  await page.mouse.down();
  await page.mouse.move(b.x - 2, b.y - 2, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press("Delete");
  await expect(key).toHaveCount(0);
});

/** What is said to be wrong. The place that reads a failed export aloud is there before one fails. */
const problems = (page: Page) => page.getByRole("alert").filter({ hasText: /\S/ });

test("the Halo film opens, plays, cancels an export and stays editable", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  const file = testInfo.outputPath("halo.rune");
  const packed = await packRune(haloFilm().doc);
  writeFileSync(file, Buffer.from(await packed.arrayBuffer()));
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await chooser).setFiles(file);
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  const canvas = page.locator(".comp-paper canvas");
  await expect(canvas).toBeVisible();
  await expect(problems(page)).toHaveCount(0);

  const time = page.getByRole("textbox", { name: "Current time" });
  await time.fill("6s");
  await time.press("Enter");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath("halo-6s.png") });

  await time.fill("0s");
  await time.press("Enter");
  const from = Date.now();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  // A slow computer takes its time to press the button, and the film goes on meanwhile.
  const passed = (Date.now() - from) / 1000;
  const [, s = 0, f = 0] = (await time.inputValue()).split(":").map(Number);
  // The clock keeps real time however many frames were drawn.
  expect(s + f / 30).toBeGreaterThan(2.5);
  expect(s + f / 30).toBeLessThan(passed + 0.1);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog.getByRole("combobox", { name: "Format" })).toBeEnabled({ timeout: 30_000 });
  await dialog.getByRole("button", { name: "Export" }).click();
  await page.getByRole("button", { name: /^Exports:/ }).click();
  const list = page.getByRole("dialog", { name: "Exports" });
  await expect
    .poll(async () => Number(await list.getByRole("progressbar").getAttribute("value")), {
      timeout: 60_000,
    })
    .toBeGreaterThan(3);
  await list.getByRole("button", { name: "Cancel export" }).click();
  await expect(list).toHaveCount(0);
  // The preview still draws after a cancelled export.
  await time.fill("6s");
  await time.press("Enter");
  await page.waitForTimeout(800);
  await page.screenshot({ path: testInfo.outputPath("halo-after.png") });
  await expect(problems(page)).toHaveCount(0);
});
