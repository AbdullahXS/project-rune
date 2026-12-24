import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const { version } = JSON.parse(
  readFileSync(new URL("../../desktop/src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);

test("About Rune shows the version and what is new in it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "About Rune" }).click();
  const about = page.getByRole("dialog", { name: "About Rune" });
  await expect(about.getByRole("definition").first()).toHaveText(version);
  await expect(about.getByText("This version", { exact: true })).toBeVisible();
  await expect(about.locator("details[open] li").first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("about.png") });
  await about.getByRole("button", { name: "Done" }).click();
  await expect(about).toBeHidden();
});
