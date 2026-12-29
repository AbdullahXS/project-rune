import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import {
  cube,
  film,
  font,
  glb,
  hdr,
  openRune,
  picture,
  png,
  projectOf,
  svg,
  upload,
  wav,
  withFilm,
} from "./asset-files.ts";
import { BUILT, expect, NEEDS_SOURCES, type Page, test } from "./fixtures.ts";
import { canvas, createProject, waitSaved } from "./helpers.ts";
import { look } from "./look.ts";

const SHOTS = "../../.tmp/my-assets";
mkdirSync(SHOTS, { recursive: true });

/** Colours change at once, so that no picture is taken halfway between two themes. */
const still = (page: Page) => page.addStyleTag({ content: "* { transition: none !important }" });
const files = (page: Page) => page.locator(".ma .as-item");
const blobCount = (page: Page) =>
  page.evaluate(async () => {
    const { getPlatform } = await import(/* @vite-ignore */ "/src/platform/index.ts" as string);
    return ((await getPlatform().blobs.keys()) as string[]).length;
  });
const add = async (page: Page, ...list: ReturnType<typeof upload>[]) => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add files" }).first().click();
  await (await chooser).setFiles(list);
};

test("files of all projects once, found, sorted, kept and used again", async ({ page }) => {
  test.setTimeout(180_000);
  const loaf = png(600, 400, [200, 120, 40], [90, 40, 20]);
  await openRune(page, projectOf("Bakery", [picture("Loaf", loaf)]));
  await openRune(
    page,
    projectOf("Market", [
      picture("Bread", loaf),
      picture("Stall", png(500, 400, [30, 120, 60], [220, 220, 200])),
    ]),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "My assets" }).click();
  // The same picture in two projects is one file here.
  await expect(files(page)).toHaveCount(2);
  await expect(files(page).filter({ hasText: "2 projects" })).toHaveCount(1);

  await add(
    page,
    upload("Mark.svg", svg(), "image/svg+xml"),
    upload("Wide.webm", film(), "video/webm"),
    upload("Tone.wav", wav(), "audio/wav"),
    upload("Pyramid.glb", glb(), "model/gltf-binary"),
    upload("Sky.hdr", hdr()),
    upload("Warm.cube", cube()),
    upload("Geist.woff2", font(), "font/woff2"),
  );
  await expect(files(page)).toHaveCount(9, { timeout: 90_000 });
  await page.getByRole("button", { name: "In no project" }).click();
  await expect(files(page)).toHaveCount(7);
  await page.getByRole("button", { name: /^All files/ }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${SHOTS}/all.png` });

  // A favourite, a tag and a collection of one's own.
  await files(page).getByRole("button", { name: "Pyramid", exact: true }).click();
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByRole("button", { name: "Favourite" }).click();
  await page.screenshot({ path: `${SHOTS}/details.png` });
  await page.getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(files(page)).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(files(page)).toHaveCount(1);
  await page.getByRole("button", { name: /^All files/ }).click();
  await page.getByRole("searchbox", { name: "Search my assets" }).fill("tone");
  await expect(files(page)).toHaveCount(1);

  // Offline as well: nothing here is fetched from anywhere.
  await createProject(page, "Third");
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "My assets" }).click();
  const dialog = page.getByRole("dialog", { name: "My assets" });
  await dialog.getByRole("searchbox", { name: "Search my assets" }).fill("stall");
  await page.screenshot({ path: `${SHOTS}/take.png` });
  await dialog.getByRole("button", { name: "Insert Stall" }).click();
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await waitSaved(page);
});

test("clean-up shows what it removes and keeps what anything names", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  const shared = png(500, 300, [10, 80, 160], [220, 230, 250]);
  await openRune(
    page,
    projectOf(
      "Old job",
      [picture("Shown", png(420, 300, [200, 10, 60], [40, 10, 60]))],
      [
        picture("Left over", png(640, 480, [80, 80, 80], [10, 10, 10])),
        picture("Still used elsewhere", shared),
      ],
    ),
  );
  await openRune(page, projectOf("New job", [picture("Shared", shared)]));
  await waitSaved(page).catch(() => {});
  await page.goto("/#/assets");
  await expect(files(page)).toHaveCount(4 - 1);
  // Opening a project keeps an automatic version, which lists its unused files as well.
  const old = await page.evaluate(async () => {
    const { getPlatform } = await import(/* @vite-ignore */ "/src/platform/index.ts" as string);
    const all = (await getPlatform().projects.list()) as { id: string; name: string }[];
    return all.find((p) => p.name === "Old job")?.id;
  });
  const versions = () =>
    page.evaluate(async (id) => {
      const { getPlatform } = await import(/* @vite-ignore */ "/src/platform/index.ts" as string);
      return ((await getPlatform().versions.list(id)) as unknown[]).length;
    }, old);
  await page.goto(`/#/p/${old}`);
  await page.getByRole("button", { name: "Insert" }).waitFor();
  await expect.poll(versions).toBeGreaterThan(0);
  await page.goto("/#/assets");
  const before = await blobCount(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Clean up…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Left over")).toBeVisible();
  await expect(dialog.getByText("Earlier automatic versions lose these")).toBeVisible();
  await expect(dialog.getByText("1 unused, but needed elsewhere")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/clean.png` });
  await dialog.getByRole("button", { name: /^(Delete|Remove|Clean)/ }).click();
  await expect(dialog.getByRole("status")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/clean-done.png` });
  expect(await blobCount(page)).toBe(before - 1);
  await page.keyboard.press("Escape");
  await expect(files(page)).toHaveCount(2);

  // The version from before still opens and comes back, and nothing is told as missing.
  await page.goto(`/#/p/${old}`);
  await page.getByRole("button", { name: "History", exact: true }).click();
  const list = page.getByRole("complementary", { name: "History" });
  await list.locator(".hy-version").last().click();
  const compare = page.getByRole("dialog");
  await expect(compare.getByText("Then", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/clean-version.png` });
  await compare.getByRole("button", { name: "Restore everything" }).click();
  await expect(compare).toBeHidden();
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).locator("img")).toHaveCount(1);
  await expect(page.getByText(/files? (is|are) missing/)).toHaveCount(0);
});

test("clean-up removes nothing while a project cannot be read, and offers its last good copy", async ({
  page,
}) => {
  test.skip(BUILT, NEEDS_SOURCES);
  const free = picture("Free", png(300, 200, [80, 80, 80], [10, 10, 10]));
  await openRune(page, projectOf("Poster", [], [free]));
  await openRune(
    page,
    projectOf("Broken", [picture("Door", png(200, 200, [9, 90, 60], [1, 1, 9]))]),
  );
  await waitSaved(page).catch(() => {});
  const id = page.url().split("#/p/")[1] as string;
  await page.goto("/#/assets");
  await expect(files(page)).toHaveCount(2);
  // As a damaged disk leaves it behind.
  await page.evaluate(async (id) => {
    const { getPlatform } = await import(/* @vite-ignore */ "/src/platform/index.ts" as string);
    const { projects, backups } = getPlatform();
    const doc = await projects.get(id);
    await backups.put(doc);
    await projects.put({ ...doc, nodes: { n_x: { nonsense: true } } });
  }, id);
  const before = await blobCount(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Clean up…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("“Broken” cannot be read.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/clean-damaged.png` });
  expect(await blobCount(page)).toBe(before);
  await dialog.getByRole("button", { name: "Open last good copy" }).click();
  await expect(canvas(page).locator("img")).toHaveCount(1);
});

test("300 files of several projects are quick and look right", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  test.setTimeout(420_000);
  const WORDS = ["Harbour", "Pine", "Clay", "Lantern", "Orchard", "Tide", "Copper", "Meadow"];
  let n = 0;
  const some = (count: number) =>
    Array.from({ length: count }, () => {
      const i = n++;
      const hue = (i * 47) % 360;
      const rgb = (h: number, l: number) =>
        [0, 8, 4].map((k) => {
          const a = (k + h / 30) % 12;
          return Math.round(255 * (l - 0.35 * Math.max(-1, Math.min(a - 3, 9 - a, 1))));
        });
      const [w, h] = [
        [240, 160],
        [160, 200],
        [200, 200],
        [280, 140],
      ][i % 4] as [number, number];
      const spot = [0.3 + (i % 5) / 10, 0.3 + (i % 7) / 14, 0.1 + (i % 3) / 12];
      return picture(
        `${WORDS[i % WORDS.length]} ${i + 1}`,
        png(w, h, rgb(hue, 0.45), rgb((hue + 40) % 360, 0.65), spot),
      );
    });
  for (const name of ["Coast guide", "Farm shop", "Autumn campaign"]) {
    const list = some(98);
    await openRune(page, projectOf(name, list.slice(0, 60), list.slice(60)));
  }
  await page.goto("/#/assets");
  await add(
    page,
    upload("Emblem.svg", svg(), "image/svg+xml"),
    upload("Shore.webm", film(), "video/webm"),
    upload("Glass.webm", film("glass"), "video/webm"),
    upload("Bell.wav", wav(2, 440), "audio/wav"),
    upload("Tent.glb", glb(), "model/gltf-binary"),
    upload("Evening.hdr", hdr()),
    upload("Warm.cube", cube()),
    upload("Geist.woff2", font(), "font/woff2"),
  );
  await expect(page.getByRole("button", { name: /^All files 302/ })).toBeVisible({
    timeout: 120_000,
  });
  await page.reload();
  const start = Date.now();
  await expect(files(page).first()).toBeVisible();
  const opened = Date.now() - start;
  // Only what is seen is in the page.
  expect(await files(page).count()).toBeLessThan(90);
  await page.waitForTimeout(3000);
  // Down to the end and back, then every tile that shows has its picture.
  const scroller = page.locator(".ma .home-body");
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(2500);
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(500);
  await still(page);
  expect(await look(page, "my-assets", { fills: ".ma" })).toEqual([]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await files(page).first().getByRole("button").first().click();
  // The first is the font, shown with its own letters.
  const large = page.getByRole("button", { name: "Preview Geist" });
  await expect
    .poll(async () => (await large.locator(".ap-ink").boundingBox())?.height)
    .toBeGreaterThan(80);
  // Only the keyboard shows where it is: a click leaves the large picture without a ring.
  await expect(large).not.toBeFocused();
  // A drawing has no size of its own, so its kind stands there.
  await expect(files(page).filter({ hasText: "Emblem" }).locator("small")).toHaveText("Drawing");
  expect(await look(page, "my-assets-details", { widths: [390, 1440] })).toEqual([]);
  await large.click();
  await expect(page.locator(".pv-font")).toHaveCSS("opacity", "1");
  await page.screenshot({ path: `${SHOTS}/font.png` });
  await page.keyboard.press("Escape");
  await expect(page.locator(".pv-font")).toHaveCount(0);
  console.log(`opened in ${opened} ms`);
  expect(opened).toBeLessThan(6000);
});

test("a film opened on the Assets tab", async ({ page }) => {
  test.setTimeout(120_000);
  const sea = (n: number) => png(400, 260, [40, 60 + n * 30, 150], [230, 180 - n * 20, 120]);
  const list = ["Pier", "Boats", "Dunes", "Gulls"].map((name, n) => picture(name, sea(n)));
  await openRune(page, withFilm(projectOf("Short film", list)));
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  await page.getByRole("tab", { name: "Assets" }).click();
  // At least one whole row of files shows beside the timeline, without scrolling.
  await page.setViewportSize({ width: 1440, height: 900 });
  const first = page.locator(".as-panel .as-item").first();
  await expect(first).toBeInViewport({ ratio: 0.95 });
  await page.waitForTimeout(600);
  // Its words are whole: they end above the last 24 px, where the list fades out.
  const [words, port] = [
    await first.locator("small").boundingBox(),
    await page.getByRole("tabpanel", { name: "Assets" }).boundingBox(),
  ];
  if (!words || !port) throw new Error("no files shown");
  expect(words.y + words.height).toBeLessThanOrEqual(port.y + port.height - 24);
  // The pages above keep their room as well.
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeInViewport({
    ratio: 0.95,
  });
  await still(page);
  const own = async (name: string, width: number) =>
    // The zoom of the picture is not part of this panel.
    (await look(page, name, { widths: [width] })).filter((f) => !f.includes("comp-zoom-value"));
  expect(await own("film-assets", 1440)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Sidebar" }).click();
  await expect(first).toBeInViewport();
  expect(await own("film-assets", 390)).toEqual([]);
});

/** What the tab takes, in MB: its own program data, and the whole process as Windows counts it. */
async function memory(page: Page) {
  const tab = await page.context().newCDPSession(page);
  await tab.send("Performance.enable");
  await tab.send("HeapProfiler.collectGarbage");
  const { metrics } = await tab.send("Performance.getMetrics");
  const heap = metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0;
  const browser = await page.context().browser()?.newBrowserCDPSession();
  const { processInfo } = (await browser?.send("SystemInfo.getProcessInfo")) ?? { processInfo: [] };
  const sizes = processInfo
    .filter((p) => p.type === "renderer" && process.platform === "win32")
    .map((p) => {
      const line = execFileSync("tasklist", ["/FI", `PID eq ${p.id}`, "/FO", "CSV", "/NH"]);
      return Number((String(line).trim().split('","').at(-1) ?? "").replace(/\D/g, "")) / 1024;
    });
  return { heap: Math.round(heap / 2 ** 20), process: Math.round(Math.max(0, ...sizes)) };
}

// Takes minutes, so it runs only when asked: RUNE_MANY=1.
test("4000 files open, scroll and are searched without waiting", async ({ page }) => {
  test.skip(BUILT || !process.env.RUNE_MANY, "a measurement, run on request");
  test.setTimeout(460_000);
  await page.goto("/#/assets");
  await expect(page.getByRole("heading", { name: "No files" })).toBeVisible();
  const empty = await memory(page);
  for (let p = 0; p < 4; p++) {
    const list = Array.from({ length: 1000 }, (_, i) => {
      const n = p * 1000 + i;
      return picture(
        `Photo ${n}`,
        png(120, 80, [n % 256, (n >> 4) % 256, 90], [200, n % 199, (n * 7) % 256]),
      );
    });
    await openRune(page, projectOf(`Archive ${p + 1}`, [], list));
  }
  const all = page.getByRole("button", { name: /^All files/ });
  const open = async (go: () => Promise<unknown>) => {
    const start = Date.now();
    await go();
    await expect(files(page).first()).toBeVisible();
    const seen = Date.now() - start;
    await expect(all).toHaveAccessibleName(/4000/, { timeout: 60_000 });
    return { seen, whole: Date.now() - start };
  };
  // Straight from the last project, when all four are read for the first time; then after a reload.
  const first = await open(() => page.goto("/#/assets"));
  const again = await open(() => page.reload());
  expect(await files(page).count()).toBeLessThan(90);
  const opened = await memory(page);

  // From top to bottom, a screen's height every few frames, as with a wheel turned fast.
  const scrolled = await page.evaluate(async () => {
    const el = document.querySelector(".ma .home-body");
    if (!el) throw new Error("nothing to scroll");
    const gaps: number[] = [];
    let last = await new Promise<number>(requestAnimationFrame);
    while (el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
      el.scrollTop += 200;
      const now = await new Promise<number>(requestAnimationFrame);
      gaps.push(now - last);
      last = now;
    }
    gaps.sort((a, b) => a - b);
    const at = (part: number) => Math.round(gaps[Math.floor((gaps.length - 1) * part)] ?? 0);
    return { frames: gaps.length, middle: at(0.5), slow: at(0.95), slowest: at(1) };
  });
  const after = await memory(page);
  const searched = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Search my assets"]');
    if (!input) throw new Error("no search");
    const from = performance.now();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      input,
      "photo 3999",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
    while (document.querySelectorAll(".ma .as-item").length !== 1) {
      await new Promise(requestAnimationFrame);
    }
    return Math.round(performance.now() - from);
  });
  // Clean-up of all 4000, when one project of 1000 files has 50 automatic versions to unpack.
  await page.evaluate(async () => {
    const { getPlatform } = await import(/* @vite-ignore */ "/src/platform/index.ts" as string);
    const { projects, versions } = getPlatform();
    const [first] = (await projects.list()) as { id: string }[];
    const doc = await projects.get(first?.id);
    for (let n = 0; n < 50; n++) await versions.add(doc, { reason: "auto" });
  });
  await page.getByRole("button", { name: "More", exact: true }).click();
  const asked = Date.now();
  await page.getByRole("menuitem", { name: "Clean up…" }).click();
  const dialog = page.getByRole("dialog", { name: "Clean up" });
  await expect(dialog.getByText("Looking through all projects…")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Remove/ })).toBeVisible({ timeout: 90_000 });
  const cleaned = Date.now() - asked;
  console.log(
    `MANY ${JSON.stringify({ first, again, scrolled, searched, cleaned, empty, opened, after })}`,
  );
  expect(again.whole).toBeLessThan(8000);
  expect(scrolled.slow).toBeLessThan(100);
  expect(searched).toBeLessThan(500);
});
