import { readFile, writeFile } from "node:fs/promises";
import { expect, type Page, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

/** Headless Chromium has file dialogs that nothing can drive; Rune then uses the browser's older ways. */
const withoutPicker = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
    w.showSaveFilePicker = undefined;
    w.showOpenFilePicker = undefined;
  });

/** Everything Rune keeps in this browser, files by their checksums. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("rune");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const all = (store: string, what: "getAll" | "getAllKeys") =>
      new Promise<unknown[]>((resolve, reject) => {
        const asked = db.transaction(store).objectStore(store)[what]();
        asked.onsuccess = () => resolve(asked.result);
        asked.onerror = () => reject(asked.error);
      });
    const found = {
      projects: await all("documents", "getAll"),
      // Which open editor wrote it last is no part of the project: that one is gone.
      summaries: (await all("summaries", "getAll")).map((s) => ({ ...(s as object), by: null })),
      kits: await all("kits", "getAll"),
      history: (await all("history", "getAll")).flat().map((v) => {
        const { at, label, reason, files } = v as Record<string, unknown>;
        return { at, label, reason, files };
      }),
      files: (await all("blobs", "getAllKeys")).sort(),
      theme: localStorage.getItem("rune.theme"),
      size: localStorage.getItem("rune.appearance"),
    };
    db.close();
    return found;
  });

const openBackup = async (page: Page) => {
  await page.goto("/");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Backup…" }).click();
  return page.getByRole("dialog", { name: "Backup" });
};

const choose = async (page: Page, file: string) => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("dialog").getByRole("button", { name: "Choose file…" }).click();
  await (await chooser).setFiles(file);
};

test("everything comes back in an empty browser, and a damaged backup changes nothing", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  await withoutPicker(page);
  await createProject(page, "Shop");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("tab", { name: "Assets" }).click();
  const png = await page.evaluate(() => {
    const drawing = document.createElement("canvas");
    drawing.width = 240;
    drawing.height = 160;
    drawing.getContext("2d")!.fillRect(20, 20, 90, 90);
    return drawing.toDataURL("image/png").split(",")[1]!;
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "sun.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page.getByRole("button", { name: /^Insert sun/ }).click();
  await expect(canvas(page).locator("img")).toHaveAttribute("src", /^blob:/);
  await waitSaved(page);
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("complementary", { name: "History" });
  await history.getByRole("textbox", { name: "Keep this version" }).fill("Sent to client");
  await history.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(history.getByRole("button", { name: /^Sent to client/ })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("rune.theme", "light");
    localStorage.setItem("rune.appearance", '{"size":110}');
  });

  let dialog = await openBackup(page);
  await dialog.getByRole("button", { name: "Back up", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("1 project packed.");
  await page.screenshot({ path: "../../.tmp/backup-light.png" });
  const saving = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /^Save \d/ }).click();
  const download = await saving;
  expect(download.suggestedFilename()).toMatch(/^Rune-\d{4}-\d\d-\d\d\.runebackup$/);
  const file = testInfo.outputPath("all.runebackup");
  await download.saveAs(file);
  const before = await kept(page);
  expect(before.projects).toHaveLength(1);
  expect(before.history.map((v) => v.label)).toContain("Sent to client");
  expect(before.files.length).toBeGreaterThan(0);

  const other = await browser.newContext({ baseURL, colorScheme: "dark" });
  const there = await other.newPage();
  await withoutPicker(there);
  dialog = await openBackup(there);

  // One byte in the middle of the file is another one.
  const bytes = await readFile(file);
  const at = bytes.indexOf(Buffer.from(png, "base64").subarray(0, 32)) + 40;
  bytes[at] = bytes[at]! ^ 0xff;
  const damaged = testInfo.outputPath("damaged.runebackup");
  await writeFile(damaged, bytes);
  const empty = await kept(there);
  await choose(there, damaged);
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(await kept(there)).toEqual(empty);
  await there.screenshot({ path: "../../.tmp/backup-dark.png" });

  await choose(there, file);
  await expect(dialog.getByRole("status")).toContainText("1 project restored.");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(await kept(there)).toEqual(before);

  await choose(there, file);
  await expect(dialog.getByRole("status")).toContainText("Here already");
  expect(await kept(there)).toEqual(before);

  await dialog.getByRole("button", { name: "Done" }).click();
  await there.getByRole("button", { name: /^Shop/ }).first().click();
  await expect(canvas(there).locator("img")).toHaveAttribute("src", /^blob:/);
  await other.close();
});
