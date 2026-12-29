import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, switchTheme, undo } from "./helpers.ts";
import { importProject } from "./import-project.ts";
import { look } from "./look.ts";

test("finds a second main heading, selects it and fixes it as one undo step", async ({ page }) => {
  await createProject(page, "Quality");
  await insertSection(page, PATTERNS.hero);
  await insertSection(page, PATTERNS.hero);
  await expect(canvas(page).locator("h1")).toHaveCount(2);

  await page.getByRole("button", { name: /^Quality/ }).click();
  const panel = page.getByRole("complementary", { name: "Quality" });
  const issue = panel.locator('li[data-rule="multiple-h1"]');
  await expect(issue).toBeVisible();
  await issue.getByText("More than one main heading", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/quality-light.png" });

  await issue.getByRole("button", { name: /^Fix/ }).click();
  await expect(canvas(page).locator("h1")).toHaveCount(1);
  await expect(issue).toHaveCount(0);
  await undo(page);
  await expect(canvas(page).locator("h1")).toHaveCount(2);
  await expect(issue).toBeVisible();

  await switchTheme(page);
  await page.screenshot({ path: "test-results/quality-dark.png" });
  await page.keyboard.press("Escape");
});

/** A landing page whose main heading is nearly invisible: one thing is sure to be suggested. */
async function faintProject(page: Page) {
  await page.goto("/");
  const id = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { commit, createDocument } = await load("/@id/@rune/document");
    const { getPlatform } = await load("/src/platform/index.ts");
    const doc = createDocument({ name: "Faint" });
    const result = commit(
      doc,
      [
        {
          type: "node.insert",
          params: {
            parentId: doc.pages[doc.pageOrder[0]].rootId,
            node: {
              type: "section",
              style: { base: { paddingTop: 48, paddingBottom: 48, paddingLeft: 48 } },
              children: [
                {
                  type: "heading",
                  props: { text: "Barely there", level: 1 },
                  style: { base: { fontSize: 48, color: "#f2f2f2" } },
                },
                { type: "text", props: { text: "Plain words under it." } },
              ],
            },
          },
        },
      ],
      { actor: "user" },
    );
    if (!result.ok) throw new Error(result.error.message);
    await getPlatform().projects.put(result.doc);
    return result.doc.id as string;
  });
  await page.goto(`/#/p/${id}`);
  await expect(canvas(page).locator("h1")).toBeVisible();
}

test("suggestions: preview, apply as one step, undo, dismiss", async ({ page }) => {
  await faintProject(page);
  const heading = canvas(page).locator("h1");
  const colour = () => heading.evaluate((el) => getComputedStyle(el).color);
  const faint = await colour();
  await page.getByRole("button", { name: /^Quality/ }).click();
  const panel = page.getByRole("complementary", { name: "Quality" });
  const list = panel.getByRole("region", { name: "Suggestions for the design" });
  const item = list.locator('li[data-suggestion="contrast"]').first();
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText("Design score")).toBeVisible();
  await panel.getByText("Design score").click();
  await expect(panel.getByRole("meter", { name: "Contrast" })).toBeVisible();

  await item.hover();
  await expect(canvas(page).locator("#rune-quality-highlight")).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(canvas(page).locator("#rune-quality-highlight")).toHaveCount(0);

  await item.getByRole("button", { name: /^Preview/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.frameLocator('iframe[title="After"]').locator("h1")).toBeVisible();
  await page.screenshot({ path: "test-results/quality-preview.png" });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  // Looking is not applying.
  expect(await colour()).toBe(faint);

  await item.getByRole("button", { name: /^Apply/ }).click();
  await expect.poll(colour).not.toBe(faint);
  await expect(item).toHaveCount(0, { timeout: 30_000 });
  await undo(page);
  await expect.poll(colour).toBe(faint);
  await expect(item).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "test-results/quality-suggestions.png" });

  await item.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(item).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /^Quality/ }).click();
  await expect(panel.getByText("Design score")).toBeVisible({ timeout: 30_000 });
  await expect(item).toHaveCount(0);
});

test("nothing is checked while the tool is switched off", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("rune.engine", JSON.stringify({ effects: "auto", off: ["quality"] }));
    const Real = window.Worker;
    const started: string[] = [];
    Object.assign(window, { started });
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        started.push(String(url));
        super(url, options);
      }
    };
  });
  await faintProject(page);
  await page.waitForTimeout(2_000);
  await expect(page.getByRole("button", { name: /^Quality/ })).toHaveCount(0);
  const workers = await page.evaluate(() => (window as unknown as { started: string[] }).started);
  expect(workers.filter((url) => url.includes("quality"))).toEqual([]);
  // The off-screen pages that measuring needs were never made either.
  await expect(page.locator('iframe[aria-hidden="true"]')).toHaveCount(0);
});

test("measuring only what changed gives the same boxes as measuring afresh", async ({ page }) => {
  await faintProject(page);
  const same = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { commit, createDocument } = await load("/@id/@rune/document");
    const { createMeasurer } = await load("/src/editor/quality/measure.ts");
    const start = createDocument({ name: "Twice" });
    const pageId = start.pageOrder[0];
    const root = start.pages[pageId].rootId;
    const signal = new AbortController().signal;
    const run = (doc: unknown, ops: unknown[]) => {
      const result = commit(doc, ops, { actor: "user" });
      if (!result.ok) throw new Error(result.error.message);
      return result.doc;
    };
    const section = (id: string, words: number) => ({
      type: "node.insert",
      params: {
        parentId: root,
        node: {
          id,
          type: "section",
          children: [{ id: `${id}t`, type: "text", props: { text: "word ".repeat(words) } }],
        },
      },
    });
    const first = run(start, [section("n_first00001", 5), section("n_second0001", 40)]);
    const kept = createMeasurer();
    await kept.measure(first, pageId, signal);
    const next = run(first, [
      {
        type: "node.updateProps",
        params: { nodeId: "n_first00001t", props: { text: "longer ".repeat(200) } },
      },
      section("n_third00001", 3),
      { type: "node.delete", params: { nodeId: "n_second0001" } },
    ]);
    const after = await kept.measure(next, pageId, signal);
    const fresh = createMeasurer();
    const clean = await fresh.measure(next, pageId, signal);
    kept.dispose();
    fresh.dispose();
    return [JSON.stringify(after), JSON.stringify(clean)];
  });
  expect(same[0]).toBe(same[1]);
});

test("measures and shows a page with its own font and its background picture", async ({ page }) => {
  // Far wider than any font a computer falls back on.
  const font = readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../desktop/src-tauri/fonts/unbounded-d84ca6bdf9.woff2",
    ),
  );
  await page.goto("/#/none");
  const { width, html } = await page.evaluate(async (font) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { commit, createDocument, createId } = await load("/@id/@rune/document");
    const { getPlatform } = await load("/src/platform/index.ts");
    const { createMeasurer } = await load("/src/editor/quality/measure.ts");
    const { pageHtml } = await load("/src/editor/quality/preview-html.ts");
    const { loadResources } = await load("/src/editor/export/layout.ts");
    const asset = async (kind: string, bytes: Uint8Array, mime: string, more: object) => {
      const { sha256, size } = await getPlatform().blobs.put(bytes, mime);
      return {
        id: createId("a"),
        kind,
        name: "Own",
        ...(kind === "image" && { origin: "upload" }),
        storage: { key: `local/${sha256}`, sha256, mime, bytes: size, ...more },
      };
    };
    const canvas = new OffscreenCanvas(400, 300);
    const g = canvas.getContext("2d")!;
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgb(${200 + (i % 50)} ${(i * 7) % 60} ${(i * 13) % 60})`;
      g.fillRect((i * 97) % 400, (i * 53) % 300, 20, 20);
    }
    const png = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    const picture = await asset("image", png, "image/png", { width: 400, height: 300 });
    const bytes = Uint8Array.from(atob(font), (c) => c.charCodeAt(0));
    const own = await asset("font", bytes, "font/woff2", {});
    const start = createDocument({ name: "Own", kind: "graphic" });
    const [pageId] = start.pageOrder;
    const face = {
      family: "Own Wide Face",
      source: "asset",
      assetId: own.id,
      weights: [400],
      fallback: "sans-serif",
    };
    const words = {
      type: "text",
      props: { text: "WAVES" },
      style: {
        base: {
          position: "absolute",
          left: 20,
          top: 20,
          fontSize: 72,
          color: "#ffffff",
          fontFamily: { token: "font.own" },
        },
      },
    };
    const result = commit(
      start,
      [
        { type: "asset.add", params: { asset: picture } },
        { type: "asset.add", params: { asset: own } },
        { type: "token.upsert", params: { group: "font", key: "own", value: face } },
        { type: "page.update", params: { pageId, artboard: { width: 600, height: 300 } } },
        {
          type: "node.insert",
          params: {
            parentId: start.pages[pageId].rootId,
            node: {
              type: "section",
              style: {
                base: {
                  width: 600,
                  height: 300,
                  position: "relative",
                  backgroundLayers: [{ type: "image", assetId: picture.id, size: "cover" }],
                },
              },
              children: [words],
            },
          },
        },
      ],
      { actor: "user", ids: createId },
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const measurer = createMeasurer();
    const [input] = await measurer.measure(result.doc, pageId, new AbortController().signal);
    measurer.dispose();
    const text = Object.values(result.doc.nodes as Record<string, { id: string; type: string }>);
    const { id } = text.find((n) => n.type === "text")!;
    return {
      width: input.boxes[id].width as number,
      html: pageHtml(result.doc, pageId, await loadResources(result.doc, [pageId])) as string,
    };
  }, font.toString("base64"));
  // 348.7 in the file; Arial would need about 260.
  expect(Math.abs(width - 348.7)).toBeLessThan(3);

  // The frame of the comparison: closed off, so that it shows only what it was given.
  await page.evaluate((html) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "");
    frame.title = "Shown";
    frame.srcdoc = html;
    frame.style.cssText =
      "position:fixed;left:0;top:0;width:600px;height:300px;border:0;z-index:9999";
    document.body.append(frame);
  }, html);
  const shown = page.locator('iframe[title="Shown"]');
  const inside = page.frameLocator('iframe[title="Shown"]').getByText("WAVES");
  await expect.poll(async () => (await inside.boundingBox())?.width ?? 0).toBeGreaterThan(340);
  await page.waitForTimeout(300);
  const png = await shown.screenshot({ path: "test-results/quality-own-files.png" });
  const [r, green] = await page.evaluate(async (data) => {
    const image = await createImageBitmap(
      new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]),
    );
    const g = new OffscreenCanvas(1, 1).getContext("2d")!;
    g.drawImage(image, 0, image.height * 0.7, image.width, image.height * 0.3, 0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data];
  }, png.toString("base64"));
  expect(r).toBeGreaterThan(180);
  expect(green).toBeLessThan(90);
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const sha256 = createHash("sha256").update(PNG).digest("hex");

/** Home leads to Detail, from which nothing leads away. One licence has ended, one is not noted. */
function stuckProject() {
  const doc = createDocument({ name: "Stuck", kind: "ui", ids: sequentialIds() });
  const home = doc.pages[doc.pageOrder[0] as string]?.rootId;
  const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
  const photo = (id: string, name: string, credit?: object) =>
    op("asset.add", {
      asset: {
        id,
        kind: "image",
        name,
        origin: "upload",
        ...(credit && { credit }),
        storage: {
          key: `${sha256}.png`,
          mime: "image/png",
          bytes: PNG.length,
          width: 1,
          height: 1,
          sha256,
        },
      },
    });
  const image = (id: string, name: string, assetId: string) => ({
    type: "image",
    id,
    name,
    props: { assetId },
    a11y: { alt: name },
    style: { base: { width: 80, height: 60 } },
  });
  const made = commit(
    doc,
    [
      photo("a_old0000001", "Old photo", { license: "Rented", until: "2020-01-31" }),
      photo("a_new0000001", "New photo"),
      op("page.add", {
        pageId: "p_detail01",
        name: "Detail",
        slug: "detail",
        rootId: "n_detail001",
      }),
      op("node.insert", {
        parentId: home,
        node: {
          type: "section",
          children: [
            { type: "button", props: { label: "On", href: "/detail" } },
            image("n_old0000001", "Old photo", "a_old0000001"),
            image("n_new0000001", "New photo", "a_new0000001"),
          ],
        },
      }),
      op("node.insert", {
        parentId: "n_detail001",
        node: { type: "section", children: [{ type: "text", props: { text: "The end" } }] },
      }),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.opType}: ${made.error.message}`);
  return made.doc;
}

test("screens without a way out and licences that ended are listed, and lead there", async ({
  page,
}) => {
  await page.goto("/");
  await importProject(page, stuckProject(), new Map([[sha256, PNG]]));
  await expect(page.locator(".canvas-frame-box").first()).toBeVisible();
  await page.getByRole("button", { name: /^Quality/ }).click();
  const panel = page.getByRole("complementary", { name: "Quality" });
  const stuck = panel.locator('li[data-rule="dead-end"]');
  await expect(stuck).toHaveCount(1);
  await expect(stuck).toContainText('Nothing on "Detail" leads on or back');

  const licences = panel.getByRole("region", { name: "Licences" });
  await expect(licences.locator("li")).toHaveCount(2);
  await expect(licences.locator("li").first()).toContainText("Old photo");
  await expect(licences.locator("li").first()).toContainText("Ended on ");
  await expect(licences.locator("li").nth(1)).toContainText("No licence noted");
  expect(await look(page, "quality-exits", { widths: [390, 1440] })).toEqual([]);

  // To the picture, by keyboard.
  await licences.getByRole("button", { name: /^Old photo/ }).press("Enter");
  await expect(
    page
      .getByRole("complementary", { name: "Inspector" })
      .getByRole("heading", { name: "Old photo" }),
  ).toBeVisible();
});
