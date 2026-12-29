import { readFile, writeFile } from "node:fs/promises";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { unzipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, needs, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";
import { tone } from "./tone.ts";

test.use({ baseURL: "http://127.0.0.1:5181", serviceWorkers: "allow" });

/**
 * Notes every address outside Rune that the page asks for. `faults()`: those this device did not answer
 * by itself. Fonts have Google's addresses, and the worker has to answer each of them from its store.
 * What a page still holds in memory is not asked for again: only the browser itself can say so, and an
 * address that was only ever in memory, or in the browser's own cache, counts as a fault. Safari's engine
 * and Firefox do not say it, so there only a request without an answer is one.
 */
async function watchOutside(page: Page, context: BrowserContext) {
  const asked: Request[] = [];
  const memory = new Map<string, number>();
  const says = context.browser()?.browserType().name() === "chromium";
  const browser = says ? await context.newCDPSession(page) : null;
  const addresses = new Map<string, string>();
  browser?.on("Network.requestWillBeSent", (e) => addresses.set(e.requestId, e.request.url));
  browser?.on("Network.requestServedFromCache", ({ requestId }) => {
    const url = addresses.get(requestId) ?? "";
    memory.set(url, (memory.get(url) ?? 0) + 1);
  });
  await browser?.send("Network.enable");
  const { origin } = new URL(page.url());
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.protocol.startsWith("http") || url.origin === origin) return;
    if (!request.serviceWorker()) asked.push(request);
  });
  return {
    emptyCache: () => browser?.send("Network.clearBrowserCache"),
    async faults() {
      const found: string[] = [];
      const fromWorker = new Set<string>();
      const other = new Map<string, number>();
      for (const request of asked) {
        const url = request.url();
        const answer = await request.response();
        if (!answer?.ok())
          found.push(`${url}: ${request.failure()?.errorText ?? answer?.status()}`);
        else if (answer.fromServiceWorker()) fromWorker.add(url);
        else other.set(url, (other.get(url) ?? 0) + 1);
      }
      for (const [url, times] of says ? other : []) {
        if (!fromWorker.has(url)) found.push(`${url}: never answered by the worker`);
        if (times > (memory.get(url) ?? 0)) found.push(`${url}: answered, but not from memory`);
      }
      return { found, asked: asked.length, worker: fromWorker.size, memory: other.size };
    },
  };
}

test("after one visit the app opens, edits and saves with the network off", async ({
  page,
  context,
}) => {
  await createProject(page, "Offline");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();
  const frame = canvas(page);
  await expect(frame.locator("h1").first()).toBeVisible();
  await frame.locator("h1").first().click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Edited offline");
  await waitSaved(page);
  await page.reload();
  await expect(frame.locator("h1").first()).toHaveText("Edited offline");

  // Parts loaded on demand are cached too.
  await page.getByRole("button", { name: "Design system" }).click();
  await expect(page.getByRole("complementary", { name: "Design system" })).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();

  // The design engine composes without a network, in its own worker.
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("button", { name: "Design from your words" }).click();
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("No network");
  await expect(
    dialog.getByRole("radiogroup", { name: "Compositions" }).getByRole("radio").first(),
  ).toBeAttached({ timeout: 30_000 });

  const cached = await page.evaluate(async () => {
    const out: string[] = [];
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) out.push(request.url);
    }
    return out;
  });
  expect(cached.length).toBeGreaterThan(3);
  expect(cached.filter((url) => new URL(url).pathname.startsWith("/api"))).toEqual([]);
});

/** As a first start offline after an update may find it: only the worker's own store is left. */
for (const cache of ["as it is", "empty"])
  test(`a website, a PDF and a film are exported with the network off, browser cache ${cache}`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      cache === "empty" && info.project.name !== "chromium",
      "only Chromium empties its cache for a test",
    );
    test.setTimeout(240_000);
    // The save picker cannot be driven; without it the file is downloaded.
    await page.addInitScript(() => {
      (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
    });
    await createProject(page, "On the plane");
    await insertSection(page, PATTERNS.nav);
    await insertSection(page, PATTERNS.hero);
    await waitSaved(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // Opened once more with the worker in charge, which keeps the fonts of the design.
    await page.reload();
    await expect(canvas(page).locator("h1").first()).toBeVisible();
    await page.waitForLoadState("networkidle");

    const outside = await watchOutside(page, context);
    if (cache === "empty") await outside.emptyCache();
    await context.setOffline(true);
    await page.reload();
    const heading = canvas(page).locator("h1").first();
    await expect(heading).toBeVisible();
    const words = (await heading.innerText()).trim();

    const saved = async (press: () => Promise<void>) => {
      const download = page.waitForEvent("download", { timeout: 120_000 });
      await press();
      const file = await download;
      return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
    };
    const dialog = page.getByRole("dialog", { name: "Export" });
    const exportFile = () =>
      saved(() => dialog.getByRole("button", { name: "Export file" }).click());
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const site = await exportFile();
    expect(site.name).toBe("on-the-plane-website.zip");
    const files = unzipSync(site.bytes);
    expect(Buffer.from(files["index.html"]!).toString()).toContain(words.split("\n")[0]);
    // The fonts too: a site made on the way must not look different.
    expect(Object.keys(files).some((path) => /^fonts\/.+\.woff2$/.test(path))).toBe(true);

    await page.getByRole("radio", { name: /^PDF/ }).check();
    const pdf = await exportFile();
    expect(pdf.name).toBe("on-the-plane.pdf");
    // Another program opens it: one page, with its words.
    const opened = await getDocument({ data: new Uint8Array(pdf.bytes) }).promise;
    expect(opened.numPages).toBe(1);
    const said = await (await opened.getPage(1)).getTextContent();
    const plain = (text: string) => text.replace(/\s+/g, "");
    expect(plain(said.items.map((item) => ("str" in item ? item.str : "")).join(""))).toContain(
      plain(words),
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await needs(page, "video writing");
    await page.getByRole("button", { name: "New composition" }).click();
    await page.getByRole("textbox", { name: "Seconds" }).fill("2");
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await page.getByRole("button", { name: "Add layer" }).click();
    await page.getByRole("menuitem", { name: "Rectangle", exact: true }).click();
    await page.getByRole("button", { name: "Add layer" }).click();
    await page.getByRole("menuitem", { name: "Sound…" }).click();
    await page
      .getByLabel("Sound file")
      .setInputFiles({ name: "Tone.wav", mimeType: "audio/wav", buffer: tone(2) });
    await expect(page.getByTestId("bar-Tone")).toBeVisible();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await expect(dialog.getByRole("combobox", { name: "Format" })).toBeEnabled({ timeout: 60_000 });
    await dialog.getByRole("combobox", { name: "Size" }).selectOption("0.5");
    const film = await saved(() => dialog.getByRole("button", { name: "Export" }).click());
    expect(film.name).toMatch(/\.(mp4|webm)$/);
    await writeFile(info.outputPath(film.name), film.bytes);

    // The finished file, played by the browser: its length, a picture from the middle, its sound.
    const seen = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const video = document.createElement("video");
      video.muted = true;
      video.src = URL.createObjectURL(new Blob([bytes]));
      const when = (event: string) =>
        new Promise((resolve, reject) => {
          video.addEventListener(event, resolve, { once: true });
          video.addEventListener("error", () => reject(new Error(video.error?.message)), {
            once: true,
          });
        });
      await when("loadeddata");
      const middle = when("seeked");
      video.currentTime = 1;
      await middle;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const drawing = canvas.getContext("2d")!;
      drawing.drawImage(video, 0, 0);
      const { data } = drawing.getImageData(0, 0, canvas.width, canvas.height);
      const colours = new Set<number>();
      for (let i = 0; i < data.length; i += 4) {
        colours.add(((data[i]! >> 5) << 6) | ((data[i + 1]! >> 5) << 3) | (data[i + 2]! >> 5));
      }
      const sound = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(bytes.buffer);
      const heard = sound.getChannelData(0);
      const loudest = heard.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
      return {
        length: video.duration,
        size: [canvas.width, canvas.height],
        colours: colours.size,
        sound: sound.duration,
        loudest,
        picture: canvas.toDataURL("image/png").split(",")[1]!,
      };
    }, film.bytes.toString("base64"));
    await writeFile(info.outputPath("middle.png"), Buffer.from(seen.picture, "base64"));
    expect(seen.length).toBeCloseTo(2, 0);
    expect(seen.colours).toBeGreaterThan(1);
    expect(seen.sound).toBeGreaterThan(1.9);
    expect(seen.loudest).toBeGreaterThan(0.2);
    const outward = await outside.faults();
    info.annotations.push({ type: "outside addresses", description: JSON.stringify(outward) });
    expect(outward.found).toEqual([]);
    if (info.project.name === "chromium") expect(outward.worker).toBeGreaterThan(0);
  });
