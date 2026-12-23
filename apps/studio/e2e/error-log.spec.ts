import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures.ts";
import { look } from "./look.ts";

test("uncaught errors reach the local log, without private details, and can be saved and cleared", async ({
  page,
}) => {
  // The file picker can't be driven; without it the app falls back to a download.
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /new project/i }).first()).toBeVisible();
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++)
      setTimeout(() => {
        throw new Error("Lost the file of sam@example.com");
      });
    void Promise.reject(new Error("Second problem"));
  });
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Error log" }).click();
  const dialog = page.getByRole("dialog", { name: "Error log" });
  await expect(dialog.getByText("Lost the file of [email]")).toBeVisible();
  await expect(dialog.getByText(/window × 3/)).toBeVisible();
  await expect(dialog.getByText("Second problem")).toBeVisible();
  expect((await look(page, "error-log")).join("\n")).toBe("");

  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Save as file" }).click();
  const text = await readFile(await (await download).path(), "utf8");
  expect(JSON.parse(text).entries).toHaveLength(2);
  expect(text).not.toContain("sam@");

  await dialog.getByRole("button", { name: "Clear" }).click();
  await expect(dialog.getByText("No errors")).toBeVisible();
});
