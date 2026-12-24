import { test as plain } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, undo } from "./helpers.ts";

const find = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: "Find", exact: true }).first().click();
  return page.getByRole("dialog", { name: "Find" });
};

test("built-in material is found and placed without asking anyone", async ({
  page,
  traffic,
  baseURL,
}) => {
  // The download route of saving, which a test can watch.
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await createProject(page, "Stock");
  let sheet = await find(page);
  await sheet.getByRole("button", { name: "Icons", exact: true }).click();
  await sheet.getByRole("searchbox", { name: "Search words" }).fill("anchor");
  await sheet.getByRole("button", { name: "Place anchor", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(canvas(page).locator("svg path").first()).toBeAttached();

  sheet = await find(page);
  await sheet.getByRole("button", { name: "Gradients" }).click();
  await sheet.getByRole("button", { name: "Actions for Coral dawn" }).click();
  await page.getByRole("menuitem", { name: "As background" }).click();
  await expect(sheet).toBeHidden();
  await undo(page);

  sheet = await find(page);
  await sheet.getByRole("button", { name: "Sounds" }).click();
  await sheet.getByRole("button", { name: "Keep Soft tap in Assets" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Soft tap is in Assets");
  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Save Boom as WAV" }).click();
  expect((await download).suggestedFilename()).toBe("boom.wav");

  await sheet.getByRole("button", { name: "3D light and models" }).click();
  await sheet.getByRole("button", { name: "Keep in Assets Studio soft" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Studio soft is in Assets");
  expect(traffic.foreign(baseURL!)).toEqual([]);
});

// Without the fixture that forbids foreign requests: this one asks on purpose (and is answered here).
plain("online search sends only the words, and only when asked", async ({ page }) => {
  const asked: string[] = [];
  await page.route("https://api.iconify.design/**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        icons: ["mdi:bread"],
        collections: { mdi: { name: "Material", license: { spdx: "Apache-2.0" } } },
      },
    });
  });
  await createProject(page, "Online");
  const sheet = await find(page);
  await sheet.getByRole("button", { name: "Icons", exact: true }).click();
  await sheet.getByRole("searchbox", { name: "Search words" }).fill("bread");
  expect(asked).toEqual([]);
  await sheet.getByRole("button", { name: "Search online" }).click();
  await expect(sheet.getByRole("button", { name: /Keep bread .* in Assets/ })).toBeVisible();
  expect([...new Set(asked.filter((u) => u.includes("/search")))]).toEqual([
    "https://api.iconify.design/search?query=bread&limit=32",
  ]);
});
