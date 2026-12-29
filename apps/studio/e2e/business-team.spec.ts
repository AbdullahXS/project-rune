/**
 * How a team hands a project to each other, against the real backend: shared from the editor, opened
 * by a link, talked about on the design, told about it, and found on the start page.
 */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { createAccount, json, newOwner, photo } from "./business-helpers.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const sections = (page: Page) => canvas(page).locator("section");
const comments = (page: Page) => page.getByRole("complementary", { name: "Comments" });
const pin = (page: Page) => page.getByTestId("comment-pin");
/** A window of its own for somebody else. */
const another = async (browser: Browser) =>
  (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();

/** Nothing may stick out at the side of a small window either. */
async function onPhone(page: Page, name: string) {
  const before = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(0);
  await photo(page, name);
  if (before) await page.setViewportSize(before);
}

test("a project is shared, opened by its link and talked about, and strangers see nothing", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const run = `m${Date.now().toString(36)}`;
  const { org, api } = await newOwner(
    page,
    `olive-${run}@example.com`,
    "Olive Owner",
    "Studio Five",
  );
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
  const mia = await another(browser);
  await mia.goto(invitation);
  await mia.getByRole("button", { name: "Create an account" }).click();
  await createAccount(mia, `mia-${run}@example.com`, "Mia Member");
  await mia.getByRole("button", { name: "Accept invitation" }).click();
  await expect(mia).toHaveURL(/#\/b\/[^/]+\/home$/);

  // From a project that is only on Olive's device to one the team has, without leaving the editor.
  await createProject(page, "Poster");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("button", { name: "Comments", exact: true }).click();
  await expect(comments(page)).toContainText("Only you have this project");
  await comments(page).getByRole("button", { name: "Share with your team" }).click();
  await expect(dialog.getByRole("combobox", { name: "Workspace" })).toContainText("Our own");
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  const address = dialog.getByRole("textbox", { name: "Link for colleagues" });
  await expect(address).toHaveValue(/#\/b\/[^/]+\/open\/[^/]+$/, { timeout: 30_000 });
  await expect(dialog).toContainText("Mia Member");
  await photo(page, "team-share");
  const link = await address.inputValue();
  await dialog.getByRole("button", { name: "Close" }).last().click();

  // Olive writes on an element and names Mia.
  await sections(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Comment on this…" }).click();
  const field = comments(page).getByRole("combobox", { name: "Comment", exact: true });
  await expect(field).toBeFocused();
  await field.pressSequentially("Is this blue right, @mi");
  await expect(comments(page).getByRole("option", { name: "Mia Member" })).toBeVisible();
  await field.press("Enter");
  await expect(field).toHaveValue("Is this blue right, @Mia Member ");
  await field.press("Control+Enter");
  await expect(comments(page).getByRole("listitem")).toContainText("Is this blue right");
  await expect(pin(page)).toHaveCount(1);
  await photo(page, "team-comment");
  await onPhone(page, "team-comment-390");

  // Mia hears of it and lands on the design, at the comment.
  await mia.getByRole("button", { name: "Notifications, 1 unread" }).click();
  await mia.getByRole("button", { name: /Olive Owner mentioned you in Poster/ }).click();
  await expect(sections(mia).first()).toBeVisible({ timeout: 30_000 });
  await expect(comments(mia)).toContainText("Is this blue right");
  await expect(pin(mia)).toHaveCount(1);
  await comments(mia).getByRole("combobox", { name: "Answer" }).fill("A little lighter, I think");
  await comments(mia).getByRole("button", { name: "Answer" }).click();
  // Olive sees it without asking, and it is in the bell of the editor.
  await expect(comments(page)).toContainText("A little lighter, I think", { timeout: 10_000 });
  await expect(page.getByRole("button", { name: /^Notifications, \d unread/ })).toBeVisible();
  await comments(page).getByRole("button", { name: "Done" }).first().click();
  await expect(pin(page)).toHaveCount(0);
  await expect(pin(mia)).toHaveCount(0, { timeout: 10_000 });

  // Mia changes something. On the start page Olive finds the project and who was there last.
  await insertSection(mia, PATTERNS.faq);
  await expect
    .poll(
      async () =>
        (await json<{ items: { changed_by_name: string }[] }>(page.request.get(`${api}/projects`)))
          .items[0]?.changed_by_name,
      { timeout: 30_000 },
    )
    .toBe("Mia Member");
  await page.goto("/");
  await page.getByRole("button", { name: "Studio Five" }).click();
  const row = page.getByRole("row", { name: /Poster/ });
  await expect(row).toContainText("Mia Member");
  await photo(page, "team-start");
  await onPhone(page, "team-start-390");
  await row.getByRole("button", { name: "Open Poster" }).click();
  await expect(sections(page).first()).toBeVisible({ timeout: 30_000 });

  // Over a film the drawer stands beside it, below the bars; what is said there is about the project.
  await page.getByRole("button", { name: "New composition" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByLabel("Timeline", { exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Comment…" }).click();
  await expect(comments(page)).toContainText("On Project");
  await expect(comments(page).getByRole("button", { name: "Close Comments" })).toBeInViewport();
  await photo(page, "team-film");
  await comments(page).getByRole("button", { name: "Close Comments" }).click();
  await expect(comments(page)).toBeHidden();

  // The link leads Mia there, and somebody of another organisation nowhere.
  await mia.goto("/");
  await mia.goto(link);
  await expect(mia).toHaveURL(/#\/p\//, { timeout: 30_000 });
  const eve = await another(browser);
  await newOwner(eve, `eve-${run}@example.com`, "Eve Else", "Elsewhere");
  await eve.goto(link);
  await expect(eve.getByText("You don't have access to this")).toBeVisible();
  const project = link.split("/").at(-1);
  expect((await eve.request.get(`/api/projects/${project}/comments`)).status()).toBe(404);
  for (const p of [mia, eve]) await p.context().close();
});
