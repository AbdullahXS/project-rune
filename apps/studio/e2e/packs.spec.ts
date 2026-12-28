import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import { writeZip } from "../src/features/zip.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, waitSaved } from "./helpers.ts";

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const ref = (data: Uint8Array) => ({ sha256: sha256(data), bytes: data.length });

const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const DRAWING = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M4 4h32v32z" fill="#c33"/></svg>',
);

async function makePack() {
  const about = {
    author: "Ada",
    licence: "CC0-1.0",
    source: "https://example.org/a",
    retrieved: "2026-12-24",
  };
  const items = [
    {
      id: "p",
      kind: "picture",
      name: "Grey harbour",
      tags: ["sea"],
      ...about,
      file: ref(PICTURE),
      preview: ref(PICTURE),
    },
    {
      id: "i",
      kind: "illustration",
      name: "Red corner",
      tags: ["shape"],
      ...about,
      file: ref(DRAWING),
      preview: ref(DRAWING),
    },
  ];
  const manifest = {
    format: 1,
    id: "test",
    version: "1.0.0",
    name: "Test pack",
    bytes: PICTURE.length + DRAWING.length,
    items,
  };
  const zip = await writeZip([
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest)) },
    ...[PICTURE, DRAWING].map((data) => ({ name: `files/${sha256(data)}`, data })),
  ]);
  return Buffer.from(await zip.arrayBuffer());
}

/** The list Rune comes with, as it is once a pack is published. */
const publish = (page: Page, pack: Buffer, published = true) =>
  page.route("**/packs/list.json", (route) =>
    route.fulfill({
      json: {
        packs: [
          {
            id: "test",
            version: "1.0.0",
            name: "Test pack",
            url: "https://github.com/AbdullahXS/project-rune/releases/download/packs/test.runepack",
            ...ref(pack),
            published,
            contents: { picture: 1, illustration: 1 },
            licences: ["CC0-1.0"],
            sources: ["Example"],
            examples: [{ name: "Grey harbour" }],
          },
        ],
      },
    }),
  );

const find = async (page: Page) => {
  await page.getByRole("button", { name: "Find", exact: true }).first().click();
  return page.getByRole("dialog", { name: "Find" });
};

test("nothing is said of packs that are not published", async ({ page }) => {
  await publish(page, await makePack(), false);
  await createProject(page, "None");
  const listed = page.waitForResponse("**/packs/list.json");
  const sheet = await find(page);
  await listed;
  await expect(sheet.getByRole("button", { name: "Icons", exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Packs" })).toHaveCount(0);
});

test("a pack is added, used, and its picture outlives it", async ({ page }) => {
  const pack = await makePack();
  await publish(page, pack);
  await createProject(page, "Packs");
  let sheet = await find(page);
  await sheet.getByRole("button", { name: "Packs" }).click();
  await expect(sheet.getByText("1 photograph, 1 illustration")).toBeVisible();
  await expect(sheet.getByText("CC0 1.0 · Example")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Download Test pack" })).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/AbdullahXS\//,
  );

  const spoiled = Buffer.from(pack);
  spoiled[60]! ^= 1;
  const input = sheet.locator('input[type="file"]');
  await input.setInputFiles({ name: "a.runepack", mimeType: "", buffer: spoiled });
  await expect(sheet.getByRole("alert")).toHaveText("This is another file.");
  await input.setInputFiles({ name: "a.runepack", mimeType: "", buffer: pack });
  await expect(sheet.getByRole("button", { name: "Remove Test pack" })).toBeVisible();

  // On the shelf beside what is built in, found by a related word and with a typing mistake.
  await sheet.getByRole("button", { name: "Pictures", exact: true }).click();
  const search = sheet.getByRole("searchbox", { name: "Search words" });
  for (const words of ["ocean", "harbuor"]) {
    await search.fill(words);
    await expect(sheet.getByRole("button", { name: "Place Grey harbour" })).toBeVisible();
  }
  await sheet.getByRole("button", { name: "Illustrations" }).click();
  await search.fill("corner");
  await sheet.getByRole("button", { name: "Actions for Red corner" }).click();
  await page.getByRole("menuitem", { name: "Keep in Assets" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Red corner is in Assets");
  await sheet.getByRole("button", { name: "Pictures", exact: true }).click();
  await search.fill("grey");
  await sheet.getByRole("button", { name: "Place Grey harbour" }).click();
  await expect(sheet).toBeHidden();
  const placed = canvas(page).locator("img");
  await expect(placed).toHaveCount(1);
  await waitSaved(page);

  // Still installed after a reload; then removed.
  await page.reload();
  sheet = await find(page);
  await sheet.getByRole("button", { name: "Packs" }).click();
  await sheet.getByRole("button", { name: "Remove Test pack" }).click();
  await expect(sheet.getByRole("link", { name: "Download Test pack" })).toBeVisible();
  await page.reload();
  await expect(placed).toHaveCount(1);
  await expect
    .poll(() => placed.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(1);
  sheet = await find(page);
  await sheet.getByRole("button", { name: "Pictures", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Place Grey harbour" })).toHaveCount(0);
});
