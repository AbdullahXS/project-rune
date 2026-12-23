/** A photo of 24 megapixels: the interface keeps answering while it is adjusted. */
import { execFileSync } from "node:child_process";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

test.describe.configure({ timeout: 150_000 });

test("a 24-megapixel photo is adjusted without freezing the interface", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => {
    const seen: { start: number; length: number }[] = [];
    Object.assign(window, { longTasks: seen });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) seen.push({ start: e.startTime, length: e.duration });
    }).observe({ type: "longtask", buffered: true });
  });
  await createProject(page, "Large");
  // Grain like a camera's, so the file weighs what a photo weighs.
  const photo = await page.evaluate(async () => {
    const c = new OffscreenCanvas(6000, 4000);
    const g = c.getContext("2d")!;
    const sky = g.createLinearGradient(0, 0, 6000, 4000);
    sky.addColorStop(0, "#88a8d0");
    sky.addColorStop(1, "#3a5a30");
    g.fillStyle = sky;
    g.fillRect(0, 0, 6000, 4000);
    const tile = new OffscreenCanvas(500, 500);
    const t = tile.getContext("2d")!;
    const grain = t.createImageData(500, 500);
    for (let i = 0; i < grain.data.length; i += 4) {
      grain.data.fill((i * 7919) % 251, i, i + 3);
      grain.data[i + 3] = 22;
    }
    t.putImageData(grain, 0, 0);
    g.fillStyle = g.createPattern(tile, "repeat")!;
    g.fillRect(0, 0, 6000, 4000);
    const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.92 });
    const url = await new Promise<string>((done) => {
      const r = new FileReader();
      r.onload = () => done(r.result as string);
      r.readAsDataURL(blob);
    });
    return url.split(",")[1]!;
  });
  const now = () => page.evaluate(() => performance.now());
  const longest = (since: number) =>
    page.evaluate((since) => {
      const all = (window as unknown as { longTasks: { start: number; length: number }[] })
        .longTasks;
      return Math.round(Math.max(0, ...all.filter((t) => t.start >= since).map((t) => t.length)));
    }, since);

  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  let from = await now();
  const buffer = Buffer.from(photo, "base64");
  await (await chooser).setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer });
  const insert = page.getByRole("button", { name: /^Insert photo/ });
  await expect(insert).toBeVisible({ timeout: 60_000 });
  const importMs = Math.round((await now()) - from);
  const importTask = await longest(from);
  await insert.click();
  const img = canvas(page).locator("img");
  await expect(img).toBeVisible();
  const panel = page.getByRole("region", { name: "Edit picture" });
  await expect(panel).toBeVisible();
  // The small looks are drawn first.
  await page.waitForTimeout(5000);

  const thumb = panel.locator(".amount-thumb").first();
  await thumb.scrollIntoViewIfNeeded();
  const box = (await thumb.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const first = await img.getAttribute("src");
  await page.evaluate(() => {
    const gaps: number[] = [];
    Object.assign(window, { gaps });
    let last = performance.now();
    const tick = (t: number) => {
      gaps.push(t - last);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  from = await now();
  await page.mouse.move(x, y);
  await page.mouse.down();
  const shown = new Set<string>();
  for (let i = 1; i <= 60; i++) {
    await page.mouse.move(x + Math.sin(i / 8) * 50, y);
    await page.waitForTimeout(16);
    if (i % 5 === 0) shown.add((await img.getAttribute("src"))!);
  }
  await page.mouse.move(x + 40, y);
  shown.delete(first!);
  const dragTask = await longest(from);
  const dragMs = Math.round((await now()) - from);
  const worst = await page.evaluate(() =>
    Math.round(Math.max(...(window as unknown as { gaps: number[] }).gaps.slice(2))),
  );
  from = await now();
  await page.mouse.up();
  await expect(panel).not.toHaveAttribute("aria-busy", "true", { timeout: 60_000 });
  await page.waitForTimeout(300);
  const keepMs = Math.round((await now()) - from) - 300;
  const keepTask = await longest(from);

  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  const ids = processInfo.filter((p) => p.type === "renderer").map((p) => p.id);
  const peakMb =
    process.platform === "win32"
      ? Math.round(
          Number(
            execFileSync("powershell", [
              "-NoProfile",
              "-Command",
              `(Get-Process -Id ${ids.join(",")} | Measure-Object PeakWorkingSet64 -Maximum).Maximum`,
            ]).toString(),
          ) / 1048576,
        )
      : null;
  const size = await img.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]);
  console.log(
    "24 MP",
    JSON.stringify({
      fileMb: Math.round(buffer.length / 104857.6) / 10,
      importMs,
      importTask,
      dragMs,
      previews: shown.size,
      dragTask,
      worstFrame: worst,
      keepMs,
      keepTask,
      peakMb,
      size,
    }),
  );
  expect(shown.size).toBeGreaterThan(1);
  expect(dragTask).toBeLessThan(200);
  expect(Math.max(...size)).toBeLessThanOrEqual(4096);
});
