import { mkdirSync } from "node:fs";
import {
  cube,
  film,
  font,
  glb,
  hdr,
  meshBox,
  openRune,
  picture,
  png,
  projectOf,
  svg,
  upload,
  wav,
  withFilm,
} from "./asset-files.ts";
import { expect, type Page, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

/** The Assets panel holds every kind of file, tells which are used, and lets go of the rest. */

const SHOTS = "../../.tmp/assets-panel";
mkdirSync(SHOTS, { recursive: true });

const add = async (page: Page, ...files: ReturnType<typeof upload>[]) => {
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: /^Upload (files|images)$/ })
    .first()
    .click();
  await (await chooser).setFiles(files);
};
const actionsOf = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^Asset actions for ${name}`) });
const panel = (page: Page) => page.getByRole("tabpanel", { name: "Assets" });

const everything = () => [
  upload("Poster.png", png(320, 200, [220, 60, 40], [40, 60, 160]), "image/png"),
  upload("Mark.svg", svg(), "image/svg+xml"),
  upload("Wide.webm", film(), "video/webm"),
  upload("Tone.wav", wav(), "audio/wav"),
  upload("Pyramid.glb", glb(), "model/gltf-binary"),
  upload("Sky.hdr", hdr()),
  upload("Warm.cube", cube()),
  upload("Geist.woff2", font(), "font/woff2"),
];

test("all nine kinds are shown, put in by dragging, and removed", async ({ page }) => {
  test.setTimeout(360_000);
  await openRune(page, withFilm(projectOf("Nine kinds", [], [meshBox("Block")])));
  await page.getByRole("tab", { name: "Assets" }).click();
  await add(page, ...everything());
  const names = ["Poster", "Mark", "Wide", "Tone", "Pyramid", "Sky", "Warm", "Geist", "Block"];
  await expect(page.getByRole("button", { name: "Delete 9 unused" })).toBeVisible({
    timeout: 60_000,
  });
  // Only what is seen is in the page, so each is scrolled to.
  for (const name of names) {
    await expect(async () => {
      await panel(page).evaluate((el) =>
        el.scrollBy(0, el.scrollTop + el.clientHeight + 2 >= el.scrollHeight ? -9999 : 160),
      );
      await expect(actionsOf(page, name)).toBeAttached({ timeout: 300 });
    }).toPass({ timeout: 20_000 });
  }
  await panel(page).evaluate((el) => el.scrollTo(0, 0));
  // A picture of each: made once, then kept.
  await expect(panel(page).locator(".asset-thumb").first()).toBeVisible();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${SHOTS}/nine-page.png` });

  // Onto the page.
  const drag = async (name: string, to: { x: number; y: number }) => {
    await page.getByRole("searchbox", { name: "Search assets" }).fill(name);
    const tile = panel(page).getByRole("button", { name: new RegExp(`^(Insert|Preview) ${name}`) });
    await tile.scrollIntoViewIfNeeded();
    const box = (await tile.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 4, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
  };
  const middle = async (selector: string, down = 0.5) => {
    const box = (await page.locator(selector).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height * down };
  };
  await drag("Poster", await middle('iframe[title="Page preview"]', 0.15));
  await expect(canvas(page).locator("img")).toHaveCount(1);

  // Into the film, where the tab stays.
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("tab", { name: "Assets" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/film.png` });
  const rows = page.locator(".comp-timeline .tl-row");
  const before = await rows.count();
  let n = before;
  for (const name of ["Mark", "Wide", "Tone", "Pyramid"]) {
    const line = await middle(".comp-timeline .tl-ruler");
    await drag(name, { x: line.x, y: line.y + 6 });
    // Without a graphics card the page stands still while the first 3D programs are built.
    const timeout = name === "Pyramid" ? 120_000 : 10_000;
    await expect.poll(() => rows.count(), { message: name, timeout }).toBeGreaterThan(n);
    n = await rows.count();
  }
  // The pyramid made a 3D layer, and the block joins it there instead of making another.
  const line = await middle(".comp-timeline .tl-ruler");
  await drag("Block", { x: line.x, y: line.y + 6 });
  await expect(page.getByRole("treeitem", { name: "Block" })).toBeVisible({ timeout: 60_000 });
  expect(await rows.count()).toBe(n);
  await page.getByRole("searchbox", { name: "Search assets" }).fill("");
  await page.screenshot({ path: `${SHOTS}/film-filled.png` });

  // What nothing uses goes, films, sounds and models too, with what it frees.
  await page.getByRole("button", { name: /^Delete \d+ unused$/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/^Frees /)).toBeVisible();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Sky" })).toBeVisible();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Wide" })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/delete.png` });
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(panel(page).getByRole("button", { name: /Sky/ })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search assets" }).fill("wide");
  await expect(actionsOf(page, "Wide")).toBeAttached();
});

test("unused film, sound and model are removed together", async ({ page }) => {
  await createProject(page, "Unused");
  await page.getByRole("tab", { name: "Assets" }).click();
  await add(
    page,
    upload("Wide.webm", film(), "video/webm"),
    upload("Tone.wav", wav(), "audio/wav"),
    upload("Pyramid.glb", glb(), "model/gltf-binary"),
  );
  await expect(page.getByRole("button", { name: "Delete 3 unused" })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Delete 3 unused" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No assets")).toBeVisible();
});

test("search, filter, tags and licence for several at once", async ({ page }) => {
  const same = png(200, 150, [200, 200, 40], [30, 90, 60]);
  const list = [
    picture("Forest", png(300, 200, [20, 90, 40], [120, 200, 90])),
    picture("Beach", same),
    picture("Beach again", same),
    picture("City", png(280, 210, [80, 80, 100], [220, 200, 180])),
  ];
  await openRune(page, projectOf("Trip", list.slice(0, 2), list.slice(2)));
  await page.getByRole("tab", { name: "Assets" }).click();
  const tiles = panel(page).locator(".as-item");
  await expect(tiles).toHaveCount(4);
  await page.getByRole("searchbox", { name: "Search assets" }).fill("beach");
  await expect(tiles).toHaveCount(2);
  await page.getByRole("searchbox", { name: "Search assets" }).fill("");

  await panel(page).getByRole("checkbox", { name: "Select Forest" }).check({ force: true });
  await panel(page).getByRole("checkbox", { name: "Select City" }).check({ force: true });
  const bar = page.getByRole("toolbar", { name: "Selected assets" });
  await bar.getByRole("button", { name: "Tags" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "New tag" }).fill("Outside");
  await page.keyboard.press("Enter");
  await page.screenshot({ path: `${SHOTS}/tags.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await bar.getByRole("button", { name: "Licence" }).click();
  await dialog.getByRole("textbox", { name: "Author" }).fill("Ana Costa");
  await dialog.getByRole("combobox", { name: "Licence" }).fill("CC BY 4.0");
  await page.screenshot({ path: `${SHOTS}/licence.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await bar.getByRole("button", { name: "Clear selection" }).click();

  await page.getByRole("button", { name: "Sort and filter" }).click();
  await page.screenshot({ path: `${SHOTS}/filter.png` });
  await page.getByRole("menuitem", { name: /^Licence unknown or ending/ }).click();
  await expect(tiles).toHaveCount(2);
  await page.getByRole("button", { name: "Clear Licence" }).click();
  await page.getByRole("button", { name: "Sort and filter" }).click();
  await page.getByRole("menuitem", { name: "Outside" }).click();
  await expect(tiles).toHaveCount(2);
  await page.getByRole("button", { name: "Clear Outside" }).click();
  await panel(page).getByRole("button", { name: "Asset actions for Beach", exact: true }).click();
  await page.getByRole("menuitem", { name: "Keep one, use it everywhere" }).click();
  await expect(tiles).toHaveCount(3);
});

test("a missing file is told once and comes back when it is chosen", async ({ page }) => {
  const [here, gone] = [
    png(200, 150, [200, 60, 40], [30, 9, 60]),
    png(210, 150, [0, 90, 200], [9, 9, 9]),
  ];
  const project = projectOf("Lost", [picture("Here", here), picture("Gone", gone)]);
  const [first] = project.files;
  await openRune(page, { doc: project.doc, files: new Map([first!]) });
  await expect(page.getByText("1 file is missing")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/missing-notice.png` });
  await page.getByRole("status").getByRole("button", { name: "Find", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("region", { name: "Missing" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/missing.png` });
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Choose the file of Gone" }).click();
  await (await chooser).setFiles(upload("anything.png", gone, "image/png"));
  await expect(dialog.getByText("All files are here, each once")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect
    .poll(() =>
      canvas(page)
        .locator("img")
        .evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth)),
    )
    .toEqual([200, 210]);
});
