/** "Which file is this?" without an account: from what was exported in this browser (ADR-0054). */
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, type Page, test } from "./fixtures.ts";
import { createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 180_000 });
test.beforeEach(async ({ page }) => {
  // Saved files arrive as downloads, not through the system's save dialog.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

async function download(page: Page, button: string) {
  const waiting = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), buffer: await readFile(await file.path()) };
}
const openExport = (page: Page) =>
  page.getByRole("button", { name: "Export", exact: true }).click();
async function exported(page: Page, format: RegExp) {
  await page.getByRole("dialog").getByRole("radio", { name: format }).check();
  return download(page, "Export file");
}

/** The note is written behind the export, so nobody waits for it: the test does. */
const noted = (page: Page, count: number) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((done) => {
            const open = indexedDB.open("rune");
            open.onsuccess = () => {
              const db = open.result;
              const asked = db.transaction("records").objectStore("records").getAllKeys();
              asked.onsuccess = () => {
                db.close();
                done(asked.result.filter((key) => String(key).startsWith("exports_")).length);
              };
            };
          }),
      ),
    )
    .toBe(count);

const home = async (page: Page) => {
  await page.goto("/#/");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Which file?" }).click();
  return page.getByRole("dialog", { name: "Which file?" });
};
const ask = async (page: Page, name: string, buffer: Buffer | Uint8Array) => {
  const dialog = page.getByRole("dialog", { name: "Which file?" });
  await dialog.getByLabel("Drop or choose a file").setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(buffer),
  });
  const result = dialog.getByRole("region", { name: "Result" });
  await expect(result).toContainText(name);
  return result;
};

test("a picture, a PDF and a website are known again, and an edit is noticed", async ({
  page,
  traffic,
}) => {
  await createProject(page, "Harbour poster");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await openExport(page);
  const png = await exported(page, /^PNG/);
  const pdf = await exported(page, /^PDF/);
  const site = await exported(page, /^Website/);
  await noted(page, 3);

  await page.reload();
  const dialog = await home(page);
  await expect(dialog).toContainText("the last 3 files you saved");
  await expect(dialog).toContainText("on this device only");
  const asked = traffic.urls.length;
  let result = await ask(page, "from the client.png", png.buffer);
  await expect(result).toContainText("Harbour poster");
  await expect(result).toContainText("Home");
  await expect(result).toContainText(`${png.name} · PNG`);
  await expect(result).toContainText("Design unchanged");
  result = await ask(page, "print.pdf", pdf.buffer);
  await expect(result).toContainText("Harbour poster");
  await expect(result).toContainText(`${pdf.name} · PDF`);
  result = await ask(page, "site.zip", site.buffer);
  await expect(result).toContainText(`${site.name} · Website`);
  const index = unzipSync(site.buffer)["index.html"];
  if (!index) throw new Error("the website has no first page");
  result = await ask(page, "index.html", index);
  await expect(result).toContainText(`index.html, in ${site.name}`);

  // One byte more: it is not guessed from the name.
  result = await ask(page, png.name, Buffer.concat([png.buffer, Buffer.from("x")]));
  await expect(result).toContainText("Not known here");
  await expect(result).not.toContainText("Harbour poster");
  expect(traffic.urls.slice(asked).filter((url) => /deliveries|api/.test(url))).toEqual([]);

  // The project is one click away. An edit there is noticed.
  result = await ask(page, "again.png", png.buffer);
  await result.getByRole("button", { name: "Open Harbour poster" }).click();
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
  await expect(dialog).toBeHidden();
  await insertSection(page, PATTERNS.faq);
  await waitSaved(page);
  await home(page);
  for (const { name, buffer } of [png, pdf, site]) {
    await expect(await ask(page, name, buffer)).toContainText("Design changed since");
  }

  // Dropped beside the field it is a question too, and never opened as a design.
  await page.getByRole("dialog").evaluate(
    (element, bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(bytes)], "dropped.png"));
      for (const type of ["dragover", "drop"]) {
        element.dispatchEvent(
          new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
        );
      }
    },
    [...png.buffer],
  );
  result = dialog.getByRole("region", { name: "Result" });
  await expect(result).toContainText("dropped.png");
  await expect(result).toContainText("Harbour poster");

  // Looks, in both themes and on a phone.
  await page.screenshot({ path: "test-results/which-file-1.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/which-file-1-390.png" });
  const wide = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  // Once the colours have changed over.
  await expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().every((a) => a.playState !== "running")),
    )
    .toBe(true);
  await page.screenshot({ path: "test-results/which-file-2-390.png" });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.screenshot({ path: "test-results/which-file-2.png" });

  // Clearing is asked twice, and forgets all.
  await dialog.getByRole("button", { name: "Clear list…" }).click();
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(dialog).toContainText("it is empty");
  await noted(page, 0);
  await expect(await ask(page, png.name, png.buffer)).toContainText("Not known here");
  await page.screenshot({ path: "test-results/which-file-none.png" });
});

test("a film is known again, though it was never read back", async ({ page }) => {
  await openFilm(page, threeClips, { duration: 1, width: 320, height: 180 });
  await openExport(page);
  const dialog = page.getByRole("dialog", { name: "Export", exact: true });
  const button = dialog.getByRole("button", { name: "Export" });
  await expect(button).toBeEnabled();
  const film = await download(page, "Export");
  await noted(page, 1);
  await home(page);
  const result = await ask(page, "clip.mp4", film.buffer);
  await expect(result).toContainText("Film");
  await expect(result).toContainText(film.name);
  await expect(result).toContainText("Design unchanged");
});
