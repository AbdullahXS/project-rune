/**
 * A page of cropped, flipped and turned pictures becomes a film. The film looks like the page, and
 * neither the film nor a Lottie file made of it holds the hidden half or the place of a photo.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { CROPPED, PLACE, SECRET } from "./pdf-designs.ts";
import { exported, halves } from "./pdf-tools.ts";

test.describe.configure({ timeout: 240_000 });
test.skip(BUILT, NEEDS_SOURCES);

/** The design of the other formats, with an empty film of its size beside it, kept as a project. */
const WITH_FILM = `
  const made = await (async () => { ${CROPPED} })();
  const composition = tools.createComposition({
    name: "Film", width: 1000, height: 400, duration: 2, fps: 25, background: "#ffffff",
  });
  const result = tools.commit(made, [{ type: "composition.add", params: { composition } }], { actor: "user" });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const { getPlatform } = await tools.load("apps/studio/src/platform/index.ts");
  await getPlatform().projects.put(result.doc);
  tools.extra = result.doc.id;
  return result.doc;
`;

async function saved(page: Page, kind: string): Promise<Buffer> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export", exact: true });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: kind });
  const button = dialog.getByRole("button", { name: "Export" });
  await expect(button).toBeEnabled({ timeout: 60_000 });
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await button.click();
  return readFile(await (await download).path());
}

/** Mean difference of two pictures, and the share of pixels that are clearly another colour. */
const compared = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async (files) => {
      const [one, two] = await Promise.all(
        files.map(async (file) => {
          const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes]));
          const g = new OffscreenCanvas(1000, 400).getContext(
            "2d",
          ) as OffscreenCanvasRenderingContext2D;
          g.drawImage(image, 0, 0, 1000, 400);
          return { size: [image.width, image.height], data: g.getImageData(0, 0, 1000, 400).data };
        }),
      );
      let sum = 0;
      let off = 0;
      // The writing at the right edge is compared elsewhere: a film sets its text itself.
      for (let y = 0; y < 400; y++) {
        for (let x = 0; x < 850; x++) {
          const i = (y * 1000 + x) * 4;
          const d = Math.max(
            ...[0, 1, 2].map((c) => Math.abs((one?.data[i + c] ?? 0) - (two?.data[i + c] ?? 0))),
          );
          sum += d;
          if (d > 60) off++;
        }
      }
      return { sizes: [one?.size, two?.size], mean: sum / 340_000, off: off / 340_000 };
    },
    [a, b].map((f) => f.toString("base64")),
  );

test("a page in a film looks like the page, and what was cut off is nowhere", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  const design = await exported(page, WITH_FILM, { format: "png" });
  const canvas = Buffer.from(design.pdf, "base64");
  const id = Buffer.from(design.extra ?? "", "base64").toString();
  await page.goto(`/#/p/${id}`);
  await page
    .getByRole("region", { name: "Compositions" })
    .getByRole("button", { name: "Film", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: /^Page/ }).click();
  await page.getByRole("dialog").locator(".page-list button").first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator(".comp-notice")).toHaveCount(0);

  const still = await saved(page, "Still frame");
  await info.attach("page.png", { body: canvas, contentType: "image/png" });
  await info.attach("film.png", { body: still, contentType: "image/png" });
  const seen = await compared(page, canvas, still);
  console.log(
    `page against film: mean ${seen.mean.toFixed(2)} of 255, ${(seen.off * 100).toFixed(2)} % clearly off`,
  );
  expect(seen.sizes[1]).toEqual([1000, 400]);
  const [look] = await halves(page, [still]);
  expect(look?.hidden).toBe(0);
  expect(look?.shown).toBeGreaterThan(10_000);
  expect(seen.mean).toBeLessThan(3);
  expect(seen.off).toBeLessThan(0.01);

  const lottie = await saved(page, "Lottie");
  const file = JSON.parse(lottie.toString()) as { assets: { p?: string }[] };
  const pictures = file.assets.flatMap((a) =>
    a.p?.startsWith("data:") ? [Buffer.from(a.p.split(",")[1] ?? "", "base64")] : [],
  );
  expect(pictures.length).toBeGreaterThan(1);
  for (const part of [lottie, ...pictures]) {
    expect(part.includes(SECRET.words)).toBe(false);
    expect(part.includes(PLACE)).toBe(false);
  }
  const found = await halves(page, pictures);
  expect(found).toHaveLength(pictures.length);
  for (const { hidden } of found) expect(hidden).toBe(0);
  // The search looked in the right place: the shown half and the other photo are there, upright.
  expect(found.some((f) => f.shown > 1000)).toBe(true);
  expect(found.some((f) => f.open > 1000 && f.upright)).toBe(true);
});
