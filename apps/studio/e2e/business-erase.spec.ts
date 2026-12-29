/** Recently deleted: what was deleted is shown with its day, comes back, or goes at once. */
import { expect, type Page, test } from "@playwright/test";
import { CSRF, createAccount, json, newOwner, PASSWORD, photo } from "./business-helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `e${Date.now().toString(36)}`;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

test("a project, a library file and an organisation come back, or are erased", async ({
  page,
  browser,
}) => {
  const name = `Keep ${run}`;
  const { org, api } = await newOwner(page, `eli-${run}@example.com`, "Eli Eraser", name);
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Studio" });
  for (const title of ["Poster", "Old draft"])
    await post(`${api}/projects`, { name: title, workspace_id: workspace.id });
  await json(
    page.request.post(`${api}/resources`, {
      headers: CSRF,
      multipart: { file: { name: "Mark.png", mimeType: "image/png", buffer: PNG }, name: "Mark" },
    }),
  );
  await post("/api/projects", { name: "My sketch" });
  // One file with a client.
  const sent = await post<{ id: string }>(`${api}/deliveries`, {
    workspace_id: workspace.id,
    title: "Mark",
  });
  await json(
    page.request.post(`${api}/deliveries/${sent.id}/items`, {
      headers: CSRF,
      multipart: { file: { name: "Mark.png", mimeType: "image/png", buffer: PNG }, name: "Mark" },
    }),
  );
  await post(`${api}/deliveries/${sent.id}/ready`, {});
  await post(`${api}/deliveries/${sent.id}/send`, {
    recipients: [{ email: "sam@example.com" }],
    override_reason: "agreed",
  });
  const dialog = page.getByRole("dialog");

  // The windows say what happens before anything is deleted.
  await page.goto(`${org}/projects`);
  for (const title of ["Poster", "Old draft"]) {
    await page.getByRole("button", { name: `More for ${title}` }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(dialog).toContainText("Kept for 30 days in Recently deleted, then erased.");
    await dialog.getByRole("button", { name: "Delete project" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.goto(`${org}/resources`);
  await page.getByRole("row", { name: "Mark" }).click();
  await page.getByRole("complementary").getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toContainText("Kept for 30 days");
  await dialog.getByRole("button", { name: "Delete file" }).click();
  await expect(dialog).toBeHidden();

  // Somebody who may edit brings things back, but does not erase them for good.
  const invited = await post<{ token: string }>(`${api}/invitations`, {
    email: `cora-${run}@example.com`,
    role: "creator",
  });
  const cora = await (await browser.newContext()).newPage();
  await cora.goto(`/#/invite?token=${invited.token}`);
  await cora.getByRole("button", { name: "Create an account" }).click();
  await createAccount(cora, `cora-${run}@example.com`, "Cora Creator");
  await cora.getByRole("button", { name: "Accept invitation" }).click();
  await expect(cora).toHaveURL(/#\/b\/[^/]+\/home$/);
  await cora.getByRole("link", { name: "Recently deleted" }).click();
  await expect(row(cora, "Poster")).toBeVisible();
  await expect(cora.getByRole("button", { name: /^Erase/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Recently deleted" }).click();
  const table = page.getByRole("table", { name: "Recently deleted" });
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(row(page, "Poster")).toContainText("Project · Studio");
  await expect(row(page, "Poster")).toContainText("In 30 days");
  await expect(row(page, "Mark")).toContainText("Library file");
  await photo(page, "deleted");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Restore Poster" })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, "nothing runs off the side of a phone").toBeLessThanOrEqual(390);
  await photo(page, "deleted-phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByRole("button", { name: "Restore Poster" }).click();
  await expect(table.getByRole("row")).toHaveCount(3);
  await page.getByRole("button", { name: "Restore Mark" }).click();
  await expect(table.getByRole("row")).toHaveCount(2);
  await page.getByRole("button", { name: "Erase Old draft now" }).click();
  await expect(dialog).toContainText("This cannot be undone.");
  await photo(page, "erase");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "Old draft")).toBeVisible();
  await page.getByRole("button", { name: "Erase Old draft now" }).click();
  await dialog.getByRole("button", { name: "Erase" }).click();
  await expect(page.getByText("Nothing deleted")).toBeVisible();
  await page.goto(`${org}/projects`);
  await expect(page.getByRole("button", { name: "Open Poster" })).toBeVisible();
  await expect(page.getByText("Old draft")).toHaveCount(0);
  await page.goto(`${org}/resources`);
  await expect(page.getByRole("row", { name: "Mark" })).toBeVisible();

  // Personal projects are in the account.
  await page.goto(`${org}/projects`);
  await page.getByRole("radio", { name: "Personal" }).click();
  await page.getByRole("button", { name: "More for My sketch" }).click();
  await page.getByRole("menuitem", { name: "Delete the cloud copy" }).click();
  await dialog.getByRole("button", { name: "Delete cloud copy" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("main").getByRole("link", { name: "Recently deleted" }).click();
  await page.getByRole("button", { name: "Restore My sketch" }).click();
  await expect(row(page, "My sketch")).toHaveCount(0);

  // The whole organisation: back once, then gone.
  const remove = async () => {
    await page.goto(`${org}/settings`);
    await page.getByRole("button", { name: "Delete organisation" }).click();
    await expect(dialog).toContainText("Kept for 30 days");
    await expect(dialog).toContainText("1 client link stops working.");
    await expect(dialog.getByRole("button", { name: "Make an archive" })).toBeVisible();
    await photo(page, "delete-organisation");
    await dialog.getByRole("textbox", { name: /to confirm$/ }).fill(name);
    await dialog.getByRole("button", { name: "Delete organisation" }).click();
    await expect(dialog).toBeHidden();
    await page.goto("/#/b/account/deleted");
  };
  await remove();
  await expect(row(page, name)).toContainText("In 30 days");
  await photo(page, "deleted-account");
  await page.getByRole("button", { name: `Restore ${name}` }).click();
  await expect(row(page, name)).toHaveCount(0);
  await page.goto(`${org}/projects`);
  await expect(page.getByRole("button", { name: "Open Poster" })).toBeVisible();

  await remove();
  await page.getByRole("button", { name: `Erase ${name} now` }).click();
  const erase = dialog.getByRole("button", { name: "Erase" });
  await dialog.getByRole("textbox", { name: /to confirm$/ }).fill(name);
  await expect(erase).toBeDisabled();
  await dialog.getByLabel("Your password").fill("not my password");
  await erase.click();
  await expect(dialog).toContainText("The password is incorrect.");
  await expect(dialog).toContainText("1 client link stops working and its files are gone.");
  await dialog.getByLabel("Your password").fill(PASSWORD);
  await erase.click();
  await expect(dialog).toBeHidden();
  await expect(row(page, name)).toHaveCount(0, { timeout: 60_000 });
  expect((await page.request.get(api)).status()).toBe(404);
});
