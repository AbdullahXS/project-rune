import { expect, test } from "./fixtures.ts";
import { look } from "./look.ts";

test("settings reduce effects, switch tools off and are remembered", async ({ page }) => {
  await page.goto("/");
  const open = async () => {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
  };
  await open();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("radio", { name: "Reduced" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-effects", "reduced");
  await dialog.getByText("Styles").click();
  await expect(dialog.getByRole("switch", { name: "Styles" })).not.toBeChecked();
  expect((await look(page, "settings")).join("\n")).toBe("");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-effects", "reduced");
  await open();
  await expect(dialog.getByRole("switch", { name: "Styles" })).not.toBeChecked();
  await dialog.getByRole("radio", { name: "Full" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-effects", "reduced");
});
