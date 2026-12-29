/** A project of the account is deleted from the start page: here, in the cloud, or both. */
import { expect, test } from "@playwright/test";
import { createAccount } from "./business-helpers.ts";
import { createProject, waitSaved } from "./helpers.ts";
import { look } from "./look.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

test("delete a cloud project from the start page, and bring it back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await createAccount(page, `del-${Date.now().toString(36)}@example.com`, "Dana Deleter");
  await createProject(page, "Bakery");
  await waitSaved(page);
  await page.goto("/");

  const row = page.locator(".project-row", { hasText: "Bakery" });
  const choose = async (item: string) => {
    await row.getByRole("button", { name: "Actions for Bakery" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await choose("Upload");
  await expect(row).toContainText("Synced", { timeout: 30_000 });

  // Only here: the copy in the cloud stays, and is still in the list.
  await choose("Delete");
  await expect(dialog).toContainText("from this device. The cloud copy stays.");
  expect(await look(page, "delete-cloud", { widths: [390, 1440] })).toEqual([]);
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText("Cloud only");

  // Then that one too, by keyboard.
  await row.getByRole("button", { name: "Actions for Bakery" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Delete"]);
  await page.keyboard.press("Enter");
  await expect(dialog).toContainText("from the cloud. You can bring it back");
  await dialog.getByRole("button", { name: "Delete", exact: true }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);

  // It is where the window said, and comes back from there.
  await page.goto("/#/b/account/deleted");
  await page.getByRole("button", { name: "Restore Bakery" }).click();
  await expect(page.getByRole("row", { name: /Bakery/ })).toHaveCount(0);
  await page.goto("/");
  await expect(row).toContainText("Cloud only");

  // Both at once.
  await row
    .getByRole("button", { name: /Bakery/ })
    .first()
    .click();
  await expect(page).toHaveURL(/#\/p\//, { timeout: 30_000 });
  await page.goto("/");
  await expect(row).toContainText("Synced");
  await choose("Delete");
  await dialog.getByRole("checkbox", { name: "Delete the cloud copy too" }).check();
  await expect(dialog).toContainText("from this device and the cloud");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Actions for Bakery" })).toHaveCount(0);
});
