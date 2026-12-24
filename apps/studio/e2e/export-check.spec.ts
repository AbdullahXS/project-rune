import { mkdirSync } from "node:fs";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

const SHOTS = "../../.tmp/export-check";
mkdirSync(SHOTS, { recursive: true });

test("the export dialog says what a format loses and offers a way to keep it", async ({ page }) => {
  await createProject(page, "Check");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("tab", { name: "Assets" }).click();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 200;
    c.height = 120;
    c.getContext("2d")!.fillRect(0, 0, 200, 120);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles([
    { name: "gone.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
  ]);
  await page.getByRole("button", { name: /^Insert gone/ }).click();
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await waitSaved(page);

  const open = () => page.getByRole("button", { name: "Export", exact: true }).click();
  const check = page.getByRole("region", { name: "Export check" });
  await open();
  // A website keeps everything, so there is nothing to say.
  await expect(page.getByRole("radio", { name: "Website" })).toBeChecked();
  await expect(check).toHaveCount(0);

  await page.getByText("PNG", { exact: true }).click();
  await expect(check.getByRole("heading", { name: "Not kept in PNG" })).toBeVisible();
  await expect(check.getByText("Hover effects")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/png.png` });
  await check.getByRole("button", { name: "Use Website, keeps Hover effects" }).click();
  await expect(page.getByRole("radio", { name: "Website" })).toBeChecked();
  await expect(check).toHaveCount(0);

  // "Show" leads to the elements themselves.
  await page.getByText("PNG", { exact: true }).click();
  await check.getByRole("button", { name: /^Show Hover effects/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("2 elements selected")).toBeVisible();

  // The file of the picture is gone from this browser.
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok) => {
        const request = indexedDB.open(name!);
        request.onsuccess = () => ok(request.result);
      });
      for (const store of db.objectStoreNames) {
        if (!/blob/i.test(store)) continue;
        await new Promise((ok) => {
          const change = db.transaction(store, "readwrite");
          change.objectStore(store).clear();
          change.oncomplete = ok;
        });
      }
      db.close();
    }
  });
  await open();
  await expect(check.getByText("gone", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/missing.png` });
  await check.getByRole("button", { name: "Replace" }).click();
  await expect(page.getByRole("list", { name: "Where used" }).getByRole("listitem")).toHaveCount(1);
});
