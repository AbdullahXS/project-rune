import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test("a deleted element comes back from an earlier version, and undo takes it away again", async ({
  page,
}) => {
  await createProject(page, "History");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  const heading = canvas(page).locator("h1").first();
  const text = (await heading.innerText()).trim();

  await page.getByRole("button", { name: "History", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "History" });
  await panel.getByRole("textbox", { name: "Keep this version" }).fill("Sent to client");
  await panel.getByRole("button", { name: "Keep", exact: true }).click();
  const version = panel.getByRole("button", { name: /^Sent to client/ });
  await expect(version).toBeVisible();
  await panel.getByRole("button", { name: "Close History" }).click();

  await heading.click();
  await page.keyboard.press("Delete");
  await expect(heading).toHaveCount(0);
  await insertSection(page, PATTERNS.footer);
  await waitSaved(page);

  // Kept on this device, so it is there after opening the project again.
  await page.reload();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await version.click();
  const compare = page.getByRole("dialog", { name: "Sent to client" });
  await expect(compare.getByText("Then", { exact: true })).toBeVisible();
  await page.screenshot({ path: "../../.tmp/history-light.png" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: "../../.tmp/history-dark.png" });
  await compare
    .getByRole("listitem")
    .filter({ hasText: text.slice(0, 30) })
    .getByRole("button", { name: "Bring back" })
    .click();
  await expect(compare).toBeHidden();
  await expect(canvas(page).locator("h1").first()).toHaveText(text);
  // Work done since then stays.
  await expect(canvas(page).locator("footer, section")).toHaveCount(2);
  await expect(panel.getByRole("button", { name: /^Before restoring/ })).toBeVisible();

  await panel.getByRole("button", { name: "Close History" }).click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas(page).locator("h1")).toHaveCount(0);

  await page.getByRole("button", { name: "History", exact: true }).click();
  await version.click();
  await compare.getByRole("button", { name: "Restore everything" }).click();
  await expect(canvas(page).locator("h1").first()).toHaveText(text);
  await expect(canvas(page).locator("footer, section")).toHaveCount(1);
});
