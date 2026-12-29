/** Two people of one organisation in the same project at the same time, against the real backend. */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { createAccount, json, newOwner } from "./business-helpers.ts";
import { canvas, insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const sections = (page: Page) => canvas(page).locator("section");
const synced = (page: Page) =>
  expect(page.getByText("Synced", { exact: true })).toBeVisible({ timeout: 30_000 });

/** Olive has a new project open; Mia of the same organisation has it open in her own browser. */
async function two(page: Page, browser: Browser, run: string) {
  await newOwner(page, `olive-${run}@example.com`, "Olive Owner", `Together ${run}`);
  const org = page.url().replace(/\/home$/, "");
  const dialog = page.getByRole("dialog");
  await page.goto(`${org}/projects`);
  await page.getByRole("button", { name: "New workspace" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Our own");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog).toBeHidden();
  await page.goto(`${org}/team`);
  await page.getByRole("button", { name: "Invite people" }).first().click();
  await dialog.getByRole("textbox", { name: "Email address" }).fill(`mia-${run}@example.com`);
  await dialog.getByRole("combobox", { name: "Role" }).selectOption("creator");
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const invitation = await page.getByRole("textbox", { name: "Invitation link" }).inputValue();
  await page.getByRole("button", { name: "Done" }).click();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mia = await context.newPage();
  await mia.goto(invitation);
  await mia.getByRole("button", { name: "Create an account" }).click();
  await createAccount(mia, `mia-${run}@example.com`, "Mia Member");
  await mia.getByRole("button", { name: "Accept invitation" }).click();
  await expect(mia).toHaveURL(/#\/b\/[^/]+\/home$/);

  await page.goto(`${org}/projects`);
  await page.getByRole("button", { name: "New project" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Poster");
  await dialog.getByRole("button", { name: "Create and open" }).click();
  await insertSection(page, PATTERNS.hero);
  await synced(page);
  await mia.goto(`${org}/projects`);
  await mia.getByRole("button", { name: "Open Poster" }).click();
  await expect(sections(mia).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Mia Member is on this page")).toBeVisible({ timeout: 10_000 });
  const api = `/api/orgs/${org.split("/").at(-1)}`;
  const { items } = await json<{ items: { id: string }[] }>(page.request.get(`${api}/projects`));
  const stored = async () =>
    json<{ revision: number; document: { nodes: Record<string, { type: string }> } }>(
      page.request.get(`/api/projects/${items[0]?.id}`),
    );
  return { mia, context, stored };
}

test("what one does appears with the other, and nobody is asked anything", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const { mia, context, stored } = await two(page, browser, `t${Date.now().toString(36)}`);
  const before = await sections(page).count();

  // What the one selects, the other sees, with the name.
  await sections(mia).first().click();
  await expect(page.getByTestId("their-box").first()).toContainText("Mia Member");

  // One after the other: it comes in by itself.
  await insertSection(mia, PATTERNS.hero);
  const once = await sections(mia).count();
  expect(once).toBeGreaterThan(before);
  await expect(sections(page)).toHaveCount(once, { timeout: 15_000 });

  // Both at the same moment.
  await Promise.all([insertSection(page, PATTERNS.hero), insertSection(mia, PATTERNS.hero)]);
  const all = once + 2 * (once - before);
  await expect(sections(page)).toHaveCount(all, { timeout: 20_000 });
  await expect(sections(mia)).toHaveCount(all, { timeout: 20_000 });

  // One without a connection for a while.
  await context.setOffline(true);
  await insertSection(mia, PATTERNS.hero);
  await insertSection(page, PATTERNS.hero);
  await synced(page);
  await context.setOffline(false);
  const last = all + 2 * (once - before);
  await expect(sections(mia)).toHaveCount(last, { timeout: 40_000 });
  await expect(sections(page)).toHaveCount(last, { timeout: 40_000 });
  for (const p of [page, mia]) {
    await expect(p.getByText("Sync conflict")).toHaveCount(0);
    await synced(p);
  }

  // And then it is quiet: nobody sends anything back and forth.
  const { revision } = await stored();
  await page.waitForTimeout(6000);
  expect((await stored()).revision).toBe(revision);
  await context.close();
});

test("two tabs of one person: what is made in one is not lost by the other", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const { mia, context } = await two(page, browser, `w${Date.now().toString(36)}`);
  const other = await context.newPage();
  await other.goto(mia.url());
  await expect(sections(other).first()).toBeVisible({ timeout: 30_000 });
  const before = await sections(mia).count();

  await insertSection(mia, PATTERNS.hero);
  const each = (await sections(mia).count()) - before;
  await synced(mia);
  await insertSection(other, PATTERNS.hero);
  const all = before + 2 * each;
  await expect(sections(other)).toHaveCount(all, { timeout: 20_000 });
  await expect(sections(page)).toHaveCount(all, { timeout: 20_000 });
  await insertSection(mia, PATTERNS.hero);
  for (const p of [mia, page])
    await expect(sections(p)).toHaveCount(all + each, { timeout: 30_000 });
  await other.reload();
  await expect(sections(other)).toHaveCount(all + each, { timeout: 30_000 });
  await context.close();
});
