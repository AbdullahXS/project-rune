import { execFileSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, type CDPSession, chromium } from "@playwright/test";
import { createEffect, createLayer, type Layer } from "@rune/document";
import { openFilm } from "./film-helpers.ts";
import { expect, needs, test } from "./fixtures.ts";

/**
 * Ten minutes of film, hundreds of megabytes: the browser must not hold it. Its processes are asked
 * from outside, because what a page can measure of itself leaves most of it out.
 */
const SECONDS = 600;
const FPS = 10;
const MBPS = 4;
const MB = 1024 ** 2;

/** Private memory of the browser's processes by kind, in megabytes, without the graphics chip's. */
async function memory(cdp: CDPSession): Promise<Record<string, number>> {
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  const all = processInfo.filter((p) => p.type !== "GPU");
  const ids = all.map((p) => p.id);
  const text =
    process.platform === "win32"
      ? execFileSync("powershell.exe", [
          "-NoProfile",
          "-Command",
          `Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.PrivateMemorySize64 / 1KB)" }`,
        ]).toString()
      : execFileSync("ps", ["-o", "pid=,rss=", "-p", ids.join(",")]).toString();
  const sums: Record<string, number> = {};
  for (const line of text.trim().split(/\r?\n/)) {
    const [id, kb] = line.trim().split(/\s+/).map(Number);
    const kind = all.find((p) => p.id === id)?.type ?? "other";
    sums[kind] = (sums[kind] ?? 0) + (kb ?? 0) / 1024;
  }
  return sums;
}
const sum = (kinds: Record<string, number>) => Object.values(kinds).reduce((a, b) => a + b, 0);

test("ten minutes of film: memory stays level, and the file is whole", async ({
  baseURL,
}, info) => {
  test.setTimeout(1_500_000);
  test.skip(info.project.name !== "chromium", "The processes are asked in Chromium's own way.");
  // A browser of its own, so that no other test shares its processes, with a folder on the disk as
  // people have it: a private window keeps even its files in memory.
  const folder = await mkdtemp(join(tmpdir(), "rune-film-"));
  const context = await chromium.launchPersistentContext(folder, {
    args: ["--force_high_performance_gpu"],
    baseURL: baseURL as string,
    acceptDownloads: true,
  });
  const browser = context.browser() as Browser;
  const page = await context.newPage();
  try {
    await needs(page, "video writing");
    await page.addInitScript(() => {
      (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
    });
    await openFilm(
      page,
      (comp, ids) => [
        createLayer(comp, "shape", {
          name: "Grain",
          ids,
          end: SECONDS,
          props: { size: { v: [comp.width, comp.height] }, fill: { v: "#777777" } },
          // Noise, new in every picture, so that the film really needs its bits.
          effects: [createEffect("grain", { amount: { v: 1 } } as never, ids)],
        } as never) as Layer,
      ],
      { duration: SECONDS, fps: FPS, width: 640, height: 360 },
    );
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Export", exact: true });
    await dialog.getByRole("combobox", { name: "Quality" }).selectOption("custom");
    const rate = dialog.getByRole("spinbutton", { name: "Megabits a second" });
    await rate.fill(String(MBPS));
    await rate.press("Enter");
    const button = dialog.getByRole("button", { name: "Export" });
    await expect(button).toBeEnabled({ timeout: 30_000 });
    const download = page.waitForEvent("download", { timeout: 1_200_000 });
    download.catch(() => {});
    const started = Date.now();
    await button.click();
    await page.getByRole("button", { name: /^Exports:/ }).click();
    const bar = page.getByRole("dialog", { name: "Exports" }).getByRole("progressbar");
    const cdp = await browser.newBrowserCDPSession();
    const seen: { share: number; kinds: Record<string, number>; all: number }[] = [];
    let share = 0;
    while (share < 0.98) {
      await page.waitForTimeout(3000);
      if ((await bar.count()) === 0) break;
      const [value, max] = await Promise.all([
        bar.getAttribute("value"),
        bar.getAttribute("max"),
      ]).catch(() => [null, null]);
      if (!value) break;
      share = Number(value) / Number(max);
      if (share <= 0.05) continue;
      const kinds = await memory(cdp);
      seen.push({ share, kinds, all: sum(kinds) });
    }
    const file = await download;
    const path = await file.path();
    const { size } = await stat(path);
    console.log(
      `${(size / MB).toFixed(0)} MB in ${((Date.now() - started) / 1000).toFixed(0)} s; memory: ` +
        seen
          .map((s) => {
            const each = Object.entries(s.kinds).map(([kind, mb]) => `${kind} ${mb.toFixed(0)}`);
            return `${Math.round(s.share * 100)} % ${s.all.toFixed(0)} (${each.join(", ")})`;
          })
          .join("\n"),
    );
    expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
    expect(size).toBeGreaterThan(150 * MB);
    expect(seen.length).toBeGreaterThan(8);
    const mean = (part: typeof seen) => part.reduce((total, s) => total + s.all, 0) / part.length;
    const quarter = Math.max(2, Math.floor(seen.length / 4));
    const grown = mean(seen.slice(-quarter)) - mean(seen.slice(0, quarter));
    // Collections come and go; the film itself would be many times this.
    expect(grown).toBeLessThan(60);
    await page.close();
    await rm(path, { force: true });
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
});
