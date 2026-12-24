import type { Page } from "@playwright/test";
import type { Composition, LayerOf, RuneDocument } from "@rune/document";
import { expect, test } from "./fixtures.ts";
import { createProject, waitSaved } from "./helpers.ts";

/** Text animators, text on a path, effect points and presets, as a person uses them. */

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const presets = (page: Page) => page.getByRole("complementary", { name: "Presets" });
const compositions = (page: Page) => page.getByRole("region", { name: "Compositions" });

async function storedComp(page: Page): Promise<Composition> {
  await waitSaved(page);
  const docs = await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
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
  return Object.values((docs[0] as RuneDocument).compositions ?? {})[0] as Composition;
}

const textLayer = async (page: Page) =>
  Object.values((await storedComp(page)).layers).find((l) => l.type === "text") as LayerOf<"text">;

async function dragBy(page: Page, testId: string, dx: number, dy: number) {
  const b = (await page.getByTestId(testId).boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

const openPanel = async (page: Page, name: "Properties" | "Presets") => {
  await page.getByRole("radio", { name }).click();
};

test("animators, a path and presets", async ({ page }) => {
  test.setTimeout(180_000);
  await createProject(page, "Motion");
  await compositions(page).getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("4");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Text", exact: true }).click();

  // An animator, and its offset animated.
  await inspector(page).getByRole("button", { name: "Add animator" }).click();
  await page.getByRole("menuitem", { name: "Position" }).click();
  await inspector(page).getByRole("button", { name: "Animate Animator 1 Offset" }).click();
  const time = page.getByRole("textbox", { name: "Current time" });
  await time.fill("1s");
  await time.press("Enter");
  const offset = inspector(page).getByRole("textbox", { name: "Animator 1 Offset", exact: true });
  await offset.fill("100");
  await offset.press("Enter");
  let layer = await textLayer(page);
  expect(layer.props.animators?.[0]?.selector.offset.keys?.map((k) => [k.t, k.v])).toEqual([
    [0, 0],
    [1, 1],
  ]);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("u");
  await expect(
    page.getByRole("button", { name: /Animator 1 Offset keyframe at/ }).first(),
  ).toBeVisible();

  // Text on a circle, and a point of it moved on the stage.
  await inspector(page).getByRole("button", { name: "Put text on a path" }).click();
  await page.getByRole("menuitem", { name: "Circle" }).click();
  await expect(page.getByTestId("vertex-1")).toBeVisible();
  const before = (await textLayer(page)).props.path?.v.points[1]?.p;
  await dragBy(page, "vertex-1", -40, 20);
  expect((await textLayer(page)).props.path?.v.points[1]?.p).not.toEqual(before);
  await page.keyboard.press("Escape");

  // An effect with a point, dragged.
  await inspector(page).getByRole("button", { name: "Add effect" }).click();
  await page.getByRole("searchbox", { name: "Search effects" }).fill("flare");
  await page.getByRole("option", { name: "Lens flare" }).click();
  await dragBy(page, "point-Lens flare Light", 80, 40);
  layer = await textLayer(page);
  const flare = layer.effects[0] as { params: { center?: { v: number[] } } };
  expect(flare.params.center?.v[0]).toBeGreaterThan(0.3);

  // A preset goes on in one step and comes off in one.
  await openPanel(page, "Presets");
  const count = async () => (await textLayer(page)).props.animators?.length ?? 0;
  expect(await count()).toBe(1);
  await presets(page).getByRole("button", { name: "Rise", exact: true }).click();
  await expect.poll(count).toBe(3);
  await expect(presets(page).locator("canvas[data-drawn]").first()).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect.poll(count).toBe(1);

  // Saved, and used again after a reload.
  await presets(page).getByRole("button", { name: "Preset actions" }).click();
  await page.getByRole("menuitem", { name: "Save as preset…" }).click();
  await page.getByRole("textbox", { name: "Preset name" }).fill("Mine");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await waitSaved(page);
  await page.reload();
  await compositions(page).getByRole("button", { name: "Composition", exact: true }).click();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Text", exact: true }).click();
  await openPanel(page, "Presets");
  await presets(page).getByRole("combobox", { name: "Category" }).selectOption("own");
  await presets(page).getByRole("button", { name: "Mine", exact: true }).click();
  await expect
    .poll(async () => {
      const comp = await storedComp(page);
      const top = comp.layers[comp.layerOrder.at(-1) as string] as LayerOf<"text">;
      return [top.props.animators?.length ?? 0, top.effects.length];
    })
    .toEqual([1, 1]);
});
