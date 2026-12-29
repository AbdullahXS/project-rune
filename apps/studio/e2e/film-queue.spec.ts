import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { createLayer, type Layer } from "@rune/document";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, needs, test } from "./fixtures.ts";

/** Exports go on in the background, one after another, whatever window is open. */

const downloadsOnly = (page: Page) =>
  page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });

async function order(page: Page, kind: string, size = "0.25") {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export", exact: true });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: kind });
  await dialog.getByRole("combobox", { name: "Size" }).selectOption(size);
  const button = dialog.getByRole("button", { name: "Export" });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await button.click();
  await expect(dialog).toHaveCount(0);
}

const exportsButton = (page: Page) => page.getByRole("button", { name: /^Exports:/ });
const list = (page: Page) => page.getByRole("dialog", { name: "Exports" });

/** Where the boxes of an MP4 begin, in order. */
function boxes(file: Buffer): string[] {
  const found: string[] = [];
  for (let at = 0; at + 8 <= file.length; ) {
    let size = file.readUInt32BE(at);
    if (size === 1) size = Number(file.readBigUInt64BE(at + 8));
    found.push(file.toString("latin1", at + 4, at + 8));
    if (size < 8) break;
    at += size;
  }
  return found;
}

/** A film as a player sees it: its length, and the middle of the picture at some seconds. */
const watch = (page: Page, file: Buffer, seconds: number[]) =>
  page.evaluate(
    async ({ data, seconds }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const video = document.createElement("video");
      video.muted = true;
      video.src = URL.createObjectURL(new Blob([bytes]));
      await new Promise((done, fail) => {
        video.onloadeddata = done;
        video.onerror = () => fail(new Error(video.error?.message));
      });
      const context = new OffscreenCanvas(9, 9).getContext("2d");
      const colours: number[][] = [];
      for (const second of seconds) {
        video.currentTime = second;
        await new Promise((done) => {
          video.onseeked = done;
        });
        context?.drawImage(video, 0, 0, 9, 9);
        colours.push([...(context?.getImageData(4, 4, 1, 1).data ?? [])].slice(0, 3));
      }
      return { duration: video.duration, colours };
    },
    { data: file.toString("base64"), seconds },
  );

test("two films are made one after another while the work goes on elsewhere", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await needs(page, "video writing");
  await downloadsOnly(page);
  await openFilm(page, threeClips);
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));

  await order(page, "Video");
  await expect(exportsButton(page)).toBeVisible();
  // What is changed now is not in the film that was asked for before.
  await page.getByRole("button", { name: "C properties" }).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await order(page, "Animated picture");
  await expect(exportsButton(page)).toHaveText(/1 more|%/);
  await exportsButton(page).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("two.png") });
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);

  // Out of the composition and out of the project: they go on, and still show.
  await page.goto("/#/");
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeVisible();
  await expect(exportsButton(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath("start-page.png") });
  await expect.poll(() => downloads.length, { timeout: 180_000 }).toBe(2);
  expect(downloads[0]?.suggestedFilename()).toMatch(/^Film\.(mp4|webm)$/);
  expect(downloads[1]?.suggestedFilename()).toBe("Film.gif");
  await expect(exportsButton(page)).toHaveText("Saved");

  const film = await readFile(await (downloads[0] as Download).path());
  // What a player needs comes first, so the film can start before all of it has arrived.
  if (downloads[0]?.suggestedFilename().endsWith("mp4")) {
    const order = boxes(film);
    expect(order.indexOf("moov")).toBeGreaterThan(0);
    expect(order.indexOf("moov")).toBeLessThan(order.indexOf("mdat"));
  }
  const seen = await watch(page, film, [1, 5, 9]);
  expect(seen.duration).toBeCloseTo(12, 1);
  const wanted = [
    [0xc0, 0x39, 0x2b],
    [0x29, 0x80, 0xb9],
    [0x27, 0xae, 0x60],
  ];
  seen.colours.forEach((colour, i) => {
    colour.forEach((n, c) => {
      expect(Math.abs(n - (wanted[i]?.[c] ?? -99)), `${colour}`).toBeLessThan(8);
    });
  });

  await exportsButton(page).click();
  const again = page.waitForEvent("download");
  // Both are kept until the next one is asked for.
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  const picture = list(page).getByRole("listitem").filter({ hasText: "Film.gif" });
  await picture.getByRole("button", { name: "Download again" }).click();
  expect((await again).suggestedFilename()).toBe("Film.gif");
  await picture.getByRole("button", { name: "Remove" }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await list(page).getByRole("button", { name: "Remove" }).click();
  await expect(exportsButton(page)).toHaveCount(0);
});

test("a full disk is said, leaves nothing behind, and the film can be tried again", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  await needs(page, "video writing");
  // The window that asks where to save cannot be driven: a file of the browser's own stands for it.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.asked = 0;
    w.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => {
      w.asked = (w.asked as number) + 1;
      const full = w.asked === 1;
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(suggestedName, { create: true });
      return {
        getFile: () => handle.getFile(),
        remove: () => root.removeEntry(suggestedName),
        async createWritable() {
          const stream = await handle.createWritable();
          return {
            write: (piece: FileSystemWriteChunkType) =>
              full
                ? Promise.reject(new DOMException("No room", "QuotaExceededError"))
                : stream.write(piece),
            truncate: (size: number) => stream.truncate(size),
            close: () => stream.close(),
            abort: () => stream.abort(),
          };
        },
      };
    };
  });
  const stored = (name: string) =>
    page.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory();
      try {
        return (await (await root.getFileHandle(name)).getFile()).size;
      } catch {
        return null;
      }
    }, name);
  await openFilm(
    page,
    (comp, ids) => [createLayer(comp, "shape", { name: "Box", ids, props: {} }) as Layer],
    { duration: 1 },
  );
  await order(page, "Video");
  await expect(exportsButton(page)).toHaveText("Not saved", { timeout: 60_000 });
  await expect(page.getByRole("alert").filter({ hasText: "not enough free space" })).toHaveCount(1);
  await exportsButton(page).click();
  await expect(list(page)).toContainText("Free some space, then try again.");
  await page.screenshot({ path: info.outputPath("full.png") });
  const name = (await list(page).getByRole("listitem").locator("span").first().textContent()) ?? "";
  expect(await stored(name)).toBeNull();
  await list(page).getByRole("button", { name: "Try again" }).click();
  await expect(list(page)).toContainText("Saved", { timeout: 60_000 });
  expect(await stored(name)).toBeGreaterThan(1000);
});

test("a film is cancelled on its way", async ({ page }) => {
  test.setTimeout(120_000);
  await needs(page, "video writing");
  await downloadsOnly(page);
  let saved = 0;
  page.on("download", () => saved++);
  await openFilm(page, threeClips);
  await order(page, "Video", "1");
  await exportsButton(page).click();
  const bar = list(page).getByRole("progressbar");
  await expect.poll(async () => Number(await bar.getAttribute("value"))).toBeGreaterThan(2);
  await list(page).getByRole("button", { name: "Cancel export" }).click();
  await expect(exportsButton(page)).toHaveCount(0);
  const left = () =>
    page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const films = await root.getDirectoryHandle("films", { create: true });
      const names: string[] = [];
      for await (const name of (films as unknown as { keys(): AsyncIterable<string> }).keys()) {
        names.push(name);
      }
      return names;
    });
  await expect.poll(left, { timeout: 20_000 }).toEqual([]);
  expect(saved).toBe(0);
});
