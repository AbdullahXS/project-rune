/** What an owner can see and take away: the security log, the archive, and their own sign-ins. */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { CSRF, json, newOwner, PASSWORD, photo } from "./business-helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `s${Date.now().toString(36)}`;

test("an owner reads the log, takes everything out, and sees who tried to sign in", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  const email = `ola-${run}@example.com`;
  const { org, api } = await newOwner(page, email, "Ola Owner", `Safe ${run}`);
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Studio" });
  await post(`${api}/projects`, { name: "Poster", workspace_id: workspace.id });
  await post(`${api}/invitations`, { email: `ida-${run}@example.com`, role: "creator" });

  await page.goto(`${org}/settings`);
  const log = page.getByRole("table", { name: "Security log" });
  await expect(log).toContainText("You invited somebody");
  await expect(log).toContainText("You created the organisation");
  await expect(log).not.toContainText("example.com");
  await log.scrollIntoViewIfNeeded();
  await photo(page, "settings-owner");
  await page
    .getByRole("region", { name: "Security log" })
    .getByRole("combobox", { name: "Show" })
    .selectOption({ label: "Data" });
  await expect(log).not.toContainText("invited");

  // Everything in one file, made on the server.
  await page.getByRole("button", { name: "Make an archive" }).click();
  const download = page.getByRole("button", { name: /^Download the archive/ });
  await expect(download).toBeVisible({ timeout: 60_000 });
  const saved = page.waitForEvent("download");
  await download.click();
  const bytes = await readFile(await (await saved).path());
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(bytes.includes("Poster")).toBe(true);
  await page.getByRole("button", { name: /^Remove the archive/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(download).toHaveCount(0);

  // Somebody else tries with a wrong password; the owner sees it.
  const stranger = await browser.newContext();
  const refused = await stranger.request.post("/api/auth/login", {
    headers: CSRF,
    data: { email, password: `${PASSWORD} no` },
  });
  expect(refused.status()).toBe(401);
  await page.goto("/#/b/account/security");
  const tries = page.getByRole("table", { name: "Recent sign-ins" });
  await expect(tries.getByRole("row")).toHaveCount(3);
  await expect(tries.getByRole("row").nth(1)).toContainText("Refused");
  await photo(page, "sign-ins");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tries).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, "nothing runs off the side of a phone").toBeLessThanOrEqual(390);
  await photo(page, "sign-ins-phone");
});
