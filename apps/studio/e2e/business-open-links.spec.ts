/** Links for clients outlast the person who made them: they are listed, asked about and ended. */
import { expect, type Page, test } from "@playwright/test";
import { CSRF, json, newOwner, PASSWORD, photo } from "./business-helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `o${Date.now().toString(36)}`;

/** Nothing may run off the side of a phone. */
async function onPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await photo(page, name);
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("the open links of a team are listed, and removing somebody asks about theirs", async ({
  page,
  browser,
}) => {
  const { org, api } = await newOwner(page, `ola-${run}@example.com`, "Ola Owner", `Links ${run}`);
  const post = <T>(who: Page, url: string, data: object) =>
    json<T>(who.request.post(url, { headers: CSRF, data }));

  // Two managers, each with a link to a review of their own.
  const workspace = await post<{ id: string }>(page, `${api}/workspaces`, { name: "Bakery" });
  const project = await post<{ id: string }>(page, `${api}/projects`, {
    name: "Site",
    workspace_id: workspace.id,
  });
  const join = async (name: string) => {
    const email = `${name.toLowerCase()}-${run}@example.com`;
    const made = await post<{ token: string }>(page, `${api}/invitations`, {
      email,
      role: "manager",
    });
    const theirs = await (await browser.newContext()).newPage();
    await post(theirs, "/api/auth/register", { email, password: PASSWORD, display_name: name });
    await post(theirs, "/api/auth/login", { email, password: PASSWORD });
    await post(theirs, "/api/invitations/accept", { token: made.token });
    return theirs;
  };
  const link = async (who: Page, title: string, recipient_name: string) => {
    const review = await post<{ id: string }>(who, `${api}/reviews`, {
      title,
      project_id: project.id,
    });
    const made = await post<{ token: string }>(who, `${api}/reviews/${review.id}/links`, {
      permissions: ["view", "comment"],
      recipient_name,
    });
    return `/api/share/${made.token}`;
  };
  const status = async (address: string) => (await page.request.get(address)).status();
  const mia = await join("Mia");
  const sam = await join("Sam");
  const first = await link(mia, "Home page", "Cleo Client");
  const second = await link(sam, "Price list", "");

  await page.goto(`${org}/team`);
  const links = page.getByRole("region", { name: "Open links" });
  await expect(links.getByRole("listitem")).toHaveCount(2);
  const home = links.getByRole("listitem").filter({ hasText: "Home page" });
  await expect(home).toContainText("Cleo Client · Bakery");
  await expect(home).toContainText("Made by Mia · not opened yet · expires");
  await expect(links.getByRole("listitem").filter({ hasText: "Price list" })).toContainText(
    "Anyone with the link",
  );
  await links.scrollIntoViewIfNeeded();
  await photo(page, "open-links");

  // Removing Mia asks. Left alone, the client can go on, and the list says whose link it was.
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Remove Mia" }).click();
  await expect(dialog).toContainText("A link they made still opens for a client:");
  await expect(dialog).toContainText("Home page");
  await expect(dialog).not.toContainText("Price list");
  const end = dialog.getByRole("checkbox", { name: /^End this link/ });
  await expect(end).not.toBeChecked();
  await photo(page, "remove-member");
  await onPhone(page, "remove-member-phone");
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(home).toContainText("Made by Mia (no longer here)");
  expect(await status(first)).toBe(200);
  await links.scrollIntoViewIfNeeded();
  await onPhone(page, "open-links-phone");

  // Removing Sam and ending what they left.
  await page.getByRole("button", { name: "Remove Sam" }).click();
  await end.check();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(links.getByRole("listitem")).toHaveCount(1);
  expect(await status(second)).not.toBe(200);
  expect(await status(first)).toBe(200);

  // And the one that was kept, later.
  await home.getByRole("button", { name: "End the link to Home page for Cleo Client" }).click();
  await expect(links).toContainText("No links are open.");
  expect(await status(first)).not.toBe(200);

  await page.goto(`${org}/settings`);
  const log = page.getByRole("table", { name: "Security log" });
  await expect(log).toContainText("1 link of theirs stays open");
  await expect(log).toContainText("1 link of theirs ended");
});
