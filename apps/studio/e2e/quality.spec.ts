import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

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

  await page.getByRole("button", { name: /theme/i }).first().click();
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
