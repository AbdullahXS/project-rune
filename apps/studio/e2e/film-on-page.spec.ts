/** A film on a page: dropped there, seen as a picture, and played by the exported website. */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { createLayer, type Layer } from "@rune/document";
import { unzipSync } from "fflate";
import { type Make, openFilm } from "./film-helpers.ts";
import { expect, needs, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

/** Red, and blue in its second half. */
const twoColours: Make = (comp, ids) =>
  ["#c02020", "#2020c0"].map(
    (fill, i) =>
      createLayer(comp, "shape", {
        name: fill,
        ids,
        start: i,
        end: i + 1,
        props: { size: { v: [comp.width, comp.height] }, fill: { v: fill } },
      }) as Layer,
  );

const saved = async (page: Page, button: string) => {
  const wanted = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
  const file = await wanted;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
};

test("a film dropped on a page plays in the website", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
    w.showSaveFilePicker = undefined;
    w.showOpenFilePicker = undefined;
  });
  await openFilm(page, twoColours, { duration: 2, width: 320, height: 180 });
  await needs(page, "video writing", "video reading");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("combobox", { name: "Export as" }).selectOption({ label: "Video" });
  const film = await saved(page, "Export");
  const type = film.name.split(".").pop()!;

  await createProject(page, "Site");
  await insertSection(page, PATTERNS.hero);
  await canvas(page)
    .locator("h1")
    .evaluate(
      (el, { bytes, name }) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], name));
        const box = el.getBoundingClientRect();
        const at = { clientX: box.x + 5, clientY: box.y + 5, bubbles: true, cancelable: true };
        for (const kind of ["dragover", "drop"]) {
          el.dispatchEvent(new DragEvent(kind, { ...at, dataTransfer: data }));
        }
      },
      { bytes: [...film.bytes], name: `Tour.${type}` },
    );
  // On the canvas it stands still.
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await expect(canvas(page).locator("video")).toHaveCount(0);

  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector.getByRole("combobox", { name: "Film" })).toHaveValue(/^a_/);
  const still = canvas(page).locator("img");
  const before = await still.getAttribute("src");
  await inspector.locator("video").evaluate(
    (v: HTMLVideoElement) =>
      new Promise((done) => {
        v.requestVideoFrameCallback(done);
        v.currentTime = 1.5;
      }),
  );
  await inspector.getByRole("button", { name: "Use this moment as the picture" }).click();
  await expect(still).not.toHaveAttribute("src", before!);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: /^Website/ }).check();
  const files = unzipSync((await saved(page, "Export file")).bytes);
  const path = Object.keys(files).find((f) => f.endsWith(`.${type}`));
  expect(path).toBeDefined();
  await page.context().route(`${baseURL}/__site/**`, (route) => {
    const body = files[new URL(route.request().url()).pathname.replace("/__site/", "")];
    if (!body) return route.fulfill({ status: 404, body: "" });
    const url = route.request().url();
    const contentType = url.endsWith(".html")
      ? "text/html"
      : url.endsWith(".css")
        ? "text/css"
        : url.endsWith(type)
          ? `video/${type}`
          : "application/octet-stream";
    return route.fulfill({ body: Buffer.from(body), contentType });
  });
  const site = await page.context().newPage();
  await site.goto(`${baseURL}/__site/index.html`);
  const time = () => site.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect.poll(time).toBeGreaterThan(0);

  // Whoever asked for less motion keeps the picture.
  await site.emulateMedia({ reducedMotion: "reduce" });
  await site.reload();
  await site.waitForTimeout(500);
  expect(await time()).toBe(0);
  await expect(site.locator("video")).toHaveAttribute("poster", /\S/);
});
