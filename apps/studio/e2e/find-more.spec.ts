/** From a link, credits and closest font, with answers made up or served from this machine. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import { canvas, createProject, undo, waitSaved } from "./helpers.ts";

const HEADERS = { "access-control-allow-origin": "*" };
const require = createRequire(import.meta.url);
const font = (name: string) =>
  readFileSync(
    require.resolve(`@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`),
  );

const find = async (page: Page) => {
  await page.getByRole("button", { name: "Find", exact: true }).first().click();
  return page.getByRole("dialog", { name: "Find" });
};

test("from a link: a picture with an unknown licence, filled in, on a credits page; a sheet", async ({
  page,
}) => {
  await page.goto("/");
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 200;
      c.height = 120;
      c.getContext("2d")!.fillRect(20, 20, 60, 60);
      return c.toDataURL("image/png").split(",")[1]!;
    }),
    "base64",
  );
  await page.route("https://pictures.example.com/**", (route) =>
    route.request().url().endsWith(".csv")
      ? route.fulfill({ headers: HEADERS, body: "name,price\nBread,2\nRolls,1\n" })
      : route.fulfill({ headers: HEADERS, contentType: "image/png", body: png }),
  );
  // The dev server has no content policy, so the page reads the address itself here.
  await createProject(page, "Links");
  let sheet = await find(page);
  await sheet.getByRole("button", { name: "From link" }).click();
  await sheet.getByRole("textbox", { name: "Address" }).fill("https://pictures.example.com/a.png");
  await sheet.getByRole("button", { name: "Keep" }).click();
  await expect(sheet.getByRole("status")).toHaveText("a is in Assets");

  await sheet.getByRole("button", { name: "Credits" }).click();
  await expect(sheet.getByText("Licence unknown", { exact: true })).toBeVisible();
  await sheet.getByRole("textbox", { name: "Author" }).fill("Ada Baker");
  await sheet.getByRole("textbox", { name: "Licence" }).fill("CC BY 4.0");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByText("Ada Baker · CC BY 4.0")).toBeVisible();
  await sheet.getByRole("button", { name: "Add page" }).click();
  await expect(sheet).toBeHidden();
  await waitSaved(page);
  await undo(page);

  sheet = await find(page);
  await sheet.getByRole("button", { name: "From link" }).click();
  await sheet.getByRole("radio", { name: "Spreadsheet" }).click();
  await sheet.getByRole("textbox", { name: "Address" }).fill("https://pictures.example.com/p.csv");
  await sheet.getByRole("button", { name: "Import" }).click();
  await expect(sheet.getByRole("status")).toHaveText("2 records are in Tables and data");

  await sheet.getByRole("textbox", { name: "Address" }).fill("http://pictures.example.com/p.csv");
  await sheet.getByRole("button", { name: "Import" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Only https addresses can be used.");
});

/** Sets every font of the only project to a family this computer does not have. */
const loseFonts = (page: Page) =>
  page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((done) => {
        const open = indexedDB.open(name as string);
        open.onsuccess = () => done(open.result);
      });
      if (!db.objectStoreNames.contains("documents")) continue;
      const tx = db.transaction("documents", "readwrite");
      const store = tx.objectStore("documents");
      store.getAll().onsuccess = (e) => {
        for (const doc of (e.target as IDBRequest).result) {
          for (const entry of Object.values(doc.dna.font) as Record<string, unknown>[]) {
            Object.assign(entry, {
              family: "Helvetica Neue",
              source: "system",
              fallback: "sans-serif",
            });
          }
          store.put(doc, doc.id);
        }
      };
      await new Promise((done) => {
        tx.oncomplete = done;
      });
      db.close();
    }
  });

test("closest font: substitutes for a missing font, ordered by the lines they move", async ({
  page,
}) => {
  const same = font("geist");
  const other = font("geist-mono");
  // The stand-in of the missing font and one substitute share their widths; the others do not.
  await page.route("https://api.fontsource.org/v1/fonts/*", (route) => {
    const id = route.request().url().split("/").pop()!;
    return route.fulfill({
      headers: HEADERS,
      json: {
        variants: {
          "400": {
            normal: {
              latin: { url: { woff2: `https://cdn.jsdelivr.net/fontsource/fonts/${id}.woff2` } },
            },
          },
        },
      },
    });
  });
  await page.route("https://cdn.jsdelivr.net/fontsource/**", (route) => {
    const twin = /\/(arimo|inter)\.woff2$/.test(route.request().url());
    return route.fulfill({ headers: HEADERS, body: twin ? same : other });
  });

  await createProject(page, "Fonts");
  await page.keyboard.press("t");
  const box = (await page.locator('iframe[title="Page preview"]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 60);
  await page.keyboard.type(
    "Freshly baked every morning from flour milled a short walk away, with seeds and salt and time",
  );
  await page.keyboard.press("Escape");
  await waitSaved(page);
  await loseFonts(page);
  await page.reload();
  await expect(canvas(page).getByText("Freshly baked")).toBeVisible();

  const sheet = await find(page);
  await sheet.getByRole("button", { name: "Fonts", exact: true }).click();
  const missing = sheet.getByRole("region", { name: "Missing Helvetica Neue" });
  await missing.getByRole("button", { name: "Substitutes" }).click();
  const rows = missing.getByRole("listitem");
  // Arimo and Inter have the widths of the stand-in.
  await expect(rows.first()).toContainText("Same lines");
  await expect(rows.first()).toContainText("Arimo");
  await expect(rows.nth(1)).toContainText("Inter");
  await expect(rows.nth(1)).toContainText("Same lines");
  await missing.getByRole("button", { name: "Use Inter", exact: true }).click();
  await expect(sheet.getByRole("status").last()).toHaveText("Helvetica Neue is now Inter");
  await expect(missing).toBeHidden();
});
