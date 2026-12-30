/**
 * How much memory the whole browser takes for large work. A computer with 8 GB has about half of it
 * left beside Windows, and people have other things open: Rune may take 2.5 GB at its highest, and
 * gives it back when the work is closed. A film of ten minutes has its own test (film-long.spec.ts).
 *
 * The numbers are the memory of all processes that nothing else shares.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Browser, Page } from "@playwright/test";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

const HIGHEST = 2500;
/** What may stay behind after closing: caches, and memory the engine keeps for itself. */
const STAYS = 500;

test.skip(BUILT, NEEDS_SOURCES);
test.skip(process.platform === "darwin", "is measured on Windows and Linux");
test.describe.configure({ timeout: 240_000 });

async function used(browser: Browser): Promise<number> {
  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  await cdp.detach();
  const ids = processInfo.map((p) => p.id);
  if (process.platform === "win32") {
    const said = execFileSync("powershell", [
      "-NoProfile",
      "-Command",
      `(Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum; exit 0`,
    ]);
    return Math.round(Number(said.toString()) / 1048576);
  }
  let kb = 0;
  for (const id of ids) {
    try {
      const status = readFileSync(`/proc/${id}/status`, "utf8");
      for (const part of ["RssAnon", "VmSwap"]) {
        kb += Number(new RegExp(`${part}:\\s+(\\d+)`).exec(status)?.[1] ?? 0);
      }
    } catch {
      // Ended in between.
    }
  }
  return Math.round(kb / 1024);
}

/** Does the work, looks every second, and closes the project. */
async function measure(name: string, page: Page, browser: Browser, work: () => Promise<void>) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
  const before = await used(browser);
  let highest = before;
  let going = true;
  const watch = (async () => {
    while (going) {
      highest = Math.max(highest, await used(browser));
      await new Promise((next) => setTimeout(next, 1000));
    }
  })();
  try {
    await work();
  } finally {
    going = false;
    await watch;
  }
  const open = await used(browser);
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await expect
    .poll(
      async () => {
        await cdp.send("HeapProfiler.collectGarbage");
        return used(browser);
      },
      { timeout: 30_000, intervals: [2000], message: "memory after closing" },
    )
    .toBeLessThan(before + STAYS);
  const after = await used(browser);
  const report = `${name}: ${before} MB before, ${highest} at the highest, ${open} while open, ${after} after closing`;
  console.log(report);
  test.info().annotations.push({ type: "memory", description: report });
  expect(highest).toBeLessThan(HIGHEST);
}

const seed = (page: Page, what: "seedBigProject" | "seedFrames") =>
  page.evaluate(async (what) => {
    const path = "/src/testing/big-document.ts";
    return (await import(/* @vite-ignore */ path))[what]() as Promise<{ id: string }>;
  }, what);

test("a page of 2,000 parts, and 40 screens on one canvas", async ({ page, browser }) => {
  await measure("large projects", page, browser, async () => {
    const big = await seed(page, "seedBigProject");
    await page.goto(`/#/p/${big.id}`);
    await expect(canvas(page).getByText("Row 0.0", { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    const frames = await seed(page, "seedFrames");
    await page.goto(`/#/p/${frames.id}`);
    await expect(page.locator(".canvas-frame-box")).toHaveCount(40, { timeout: 90_000 });
    await page.waitForTimeout(5000);
  });
});

test("a photo of 24 megapixels with three layers", async ({ page, browser }) => {
  await measure("24 megapixels, three layers", page, browser, async () => {
    await createProject(page, "Large photo");
    const data = await page.evaluate(async () => {
      const c = new OffscreenCanvas(6000, 4000);
      const g = c.getContext("2d")!;
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 60; x++) {
          g.fillStyle = `hsl(${(x * 37 + y * 11) % 360} 50% ${30 + ((x * y) % 40)}%)`;
          g.fillRect(x * 100, y * 100, 100, 100);
        }
      }
      const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 32768) {
        text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      }
      return btoa(text);
    });
    await page.getByRole("tab", { name: "Assets" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload images" }).click();
    await (await chooser).setFiles({
      name: "large.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(data, "base64"),
    });
    await page.getByRole("button", { name: /^Insert large/ }).click({ timeout: 60_000 });
    await canvas(page).locator("img").dblclick({ timeout: 60_000 });
    const stage = page.getByTestId("photo-stage");
    await expect(stage).toBeVisible({ timeout: 60_000 });
    const ready = () => expect(stage).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
    await ready();
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "New layer" }).click();
      await page.getByRole("banner").getByRole("button", { name: "Layer", exact: true }).click();
      await page.getByRole("menuitem", { name: "Fill with colour" }).click();
      await ready();
    }
    await expect(page.getByRole("list", { name: "Layers" }).getByRole("listitem")).toHaveCount(3);
    await page.waitForTimeout(3000);
    await page.getByRole("button", { name: "Close without saving" }).click();
    const leave = page.getByRole("button", { name: "Discard" });
    await leave.click();
    await expect(stage).toBeHidden();
  });
});

test("a 3D scene of a dozen bodies", async ({ page, browser }) => {
  // What counts is the memory. Without a graphics card, drawing alone takes minutes.
  test.setTimeout(600_000);
  await measure("3D scene", page, browser, async () => {
    await page.getByRole("button", { name: "New project" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("3D", { exact: true }).first().click();
    await dialog.getByRole("button", { name: "Create" }).click();
    const tools = page.getByRole("toolbar", { name: "3D", exact: true });
    await expect(tools).toBeVisible({ timeout: 60_000 });
    for (let i = 0; i < 12; i++) {
      await tools.getByRole("button", { name: "Add to scene" }).click();
      await page.getByRole("menuitem", { name: i % 2 ? "Sphere" : "Box", exact: true }).click();
    }
    await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
    const stage = (await page.getByTestId("stage").boundingBox())!;
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(stage.x + stage.width / 2 + 150, stage.y + stage.height / 2, {
      steps: 12,
    });
    await page.mouse.up({ button: "middle" });
    await page.waitForTimeout(3000);
  });
});
