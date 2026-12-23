import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

/** Runs one export from the open dialog and returns the downloaded bytes. */
async function exportFile(page: Page) {
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
}

const pngSize = (bytes: Buffer) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];

const openExport = (page: Page) =>
  page.getByRole("button", { name: "Export", exact: true }).click();

/** Serves the unzipped website from the app's own origin, so nothing leaves the machine. */
async function serve(page: Page, base: string, files: Record<string, Uint8Array>) {
  await page.context().route(`${base}/__site/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__site/", "");
    const body = files[path];
    if (!body) return route.fulfill({ status: 404, body: "" });
    const type = path.endsWith(".html")
      ? "text/html"
      : path.endsWith(".css")
        ? "text/css"
        : path.endsWith(".svg")
          ? "image/svg+xml"
          : path.endsWith(".js")
            ? "text/javascript"
            : "application/octet-stream";
    return route.fulfill({ body: Buffer.from(body), contentType: type });
  });
}

/** Share of pixels that visibly differ between two PNGs, and the mean channel difference. */
function difference(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async ([x, y]) => {
      const load = async (data: string) =>
        createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const [one, two] = await Promise.all([load(x!), load(y!)]);
      const pixels = (image: ImageBitmap) => {
        const c = new OffscreenCanvas(one.width, one.height);
        const ctx = c.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, one.width, one.height).data;
      };
      const p = pixels(one);
      const q = pixels(two);
      let differing = 0;
      let total = 0;
      for (let i = 0; i < p.length; i += 4) {
        const d = [0, 1, 2].map((k) => Math.abs(p[i + k]! - q[i + k]!));
        total += d[0]! + d[1]! + d[2]!;
        if (Math.max(...d) > 32) differing++;
      }
      return {
        sizes: [one.width, one.height, two.width, two.height],
        differing: differing / (p.length / 4),
        mean: total / (p.length / 4) / 3,
      };
    },
    [a.toString("base64"), b.toString("base64")] as const,
  );
}

test("website ZIP opens as built and the PNG matches it", async ({ page, baseURL }, testInfo) => {
  await createProject(page, "Export me");
  for (const name of [PATTERNS.nav, PATTERNS.hero, PATTERNS.features, PATTERNS.footer]) {
    await insertSection(page, name);
  }
  await waitSaved(page);
  await openExport(page);
  await expect(page.getByRole("dialog", { name: "Export" })).toBeVisible();
  await page.screenshot({ path: "test-results/export-light.png" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: "test-results/export-dark.png" });

  const site = await exportFile(page);
  expect(site.name).toBe("export-me-website.zip");
  const files = unzipSync(site.bytes);
  expect(Object.keys(files)).toEqual(expect.arrayContaining(["index.html", "styles.css"]));
  await expect(page.getByText("is ready")).toBeVisible();

  await page.getByRole("radio", { name: /^PNG/ }).check();
  const one = await exportFile(page);
  expect(one.name).toBe("home@1x.png");
  const [width, height] = pngSize(one.bytes);
  expect(width).toBe(1440);

  await page.getByRole("checkbox", { name: "2x" }).check();
  const both = await exportFile(page);
  expect(both.name).toBe("export-me-png.zip");
  const images = unzipSync(both.bytes);
  expect(pngSize(Buffer.from(images["export-me/home@2x.png"]!))).toEqual([2880, height! * 2]);

  await page.getByRole("dialog").getByRole("textbox", { name: "Width", exact: true }).fill("360");
  const small = await exportFile(page);
  expect(pngSize(small.bytes)).toEqual([360, Math.round((height! * 360) / 1440)]);

  const origin = new URL(baseURL!).origin;
  await serve(page, origin, files);
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: 1440, height: 900 });
  await viewer.emulateMedia({ reducedMotion: "reduce" });
  await viewer.goto(`${origin}/__site/index.html`);
  await viewer.evaluate(() => document.fonts.ready);
  await expect(viewer.locator("h1").first()).toBeVisible();
  const shot = await viewer.screenshot({ fullPage: true });
  await viewer.close();

  await testInfo.attach("site", { body: shot, contentType: "image/png" });
  await testInfo.attach("png", { body: one.bytes, contentType: "image/png" });
  const { writeFile } = await import("node:fs/promises");
  await writeFile("test-results/compare-site.png", shot);
  await writeFile("test-results/compare-png.png", one.bytes);
  const diff = await difference(page, shot, one.bytes);
  console.log("page: PNG vs exported site", JSON.stringify(diff));
  expect(diff.sizes[1]).toBe(diff.sizes[3]);
  expect(diff.differing).toBeLessThan(0.02);
});

test("artboard: PNG and SVG match the exported page", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByText("Graphic", { exact: true }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.locator('iframe[title="Page preview"]').waitFor();
  // A wrapping paragraph, a shape and an icon.
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shapes and icons" }).click();
  await page.getByRole("button", { name: "Star shape" }).click();
  await page.getByRole("radio", { name: "Text" }).click();
  await canvas(page)
    .locator("section")
    .click({ position: { x: 120, y: 120 } });
  await page
    .getByRole("textbox", { name: "Text", exact: true })
    .fill("The quick brown fox jumps over the lazy dog, then naps for the rest of the afternoon.");
  await waitSaved(page);
  await openExport(page);

  await page.getByRole("radio", { name: /^PNG/ }).check();
  const png = await exportFile(page);
  expect(pngSize(png.bytes)).toEqual([1080, 1080]);
  await page.getByRole("radio", { name: /^SVG/ }).check();
  const svg = await exportFile(page);
  expect(svg.name).toMatch(/\.svg$/);
  await page.getByRole("radio", { name: /^Website/ }).check();
  const files = unzipSync((await exportFile(page)).bytes);

  const origin = new URL(baseURL!).origin;
  await serve(page, origin, { ...files, "page.svg": svg.bytes });
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: 1080, height: 1080 });
  await viewer.goto(`${origin}/__site/index.html`);
  await viewer.evaluate(() => document.fonts.ready);
  const shot = await viewer.screenshot();
  await viewer.goto(`${origin}/__site/page.svg`);
  await viewer.evaluate(() => document.fonts.ready);
  const vector = await viewer.screenshot();
  await viewer.close();

  const { writeFile } = await import("node:fs/promises");
  await writeFile("test-results/board-site.png", shot);
  await writeFile("test-results/board-png.png", png.bytes);
  await writeFile("test-results/board-svg.png", vector);
  const raster = await difference(page, shot, png.bytes);
  const svgDiff = await difference(page, shot, vector);
  console.log(
    "artboard: PNG vs site",
    JSON.stringify(raster),
    "SVG vs site",
    JSON.stringify(svgDiff),
  );
  expect(raster.differing).toBeLessThan(0.02);
  expect(svgDiff.differing).toBeLessThan(0.05);
});
