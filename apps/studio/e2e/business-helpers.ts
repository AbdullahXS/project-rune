/** What the business stories share: an account, an organisation, calls to the server, photographs. */
import { mkdirSync } from "node:fs";
import { type APIResponse, expect, type Page } from "@playwright/test";

export const CSRF = { "X-Rune-CSRF": "1" };
export const PASSWORD = "correct horse battery";

export async function json<T>(response: Promise<APIResponse>): Promise<T> {
  const r = await response;
  expect(r.ok(), r.ok() ? "" : `${r.url()} ${r.status()} ${await r.text()}`).toBe(true);
  const text = await r.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Photographs of both themes, only when a folder is named: RUNE_SHOTS=… */
export async function photo(page: Page, name: string) {
  const folder = process.env.RUNE_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.screenshot({ path: `${folder}/${name}-${colorScheme}.png` });
  }
}

/** Fills in the open sign-in window for a new account. */
export async function createAccount(page: Page, email: string, name: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill(name);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

/** A new person with an organisation of their own. */
export async function newOwner(page: Page, email: string, name: string, organisation: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create an account" }).click();
  await createAccount(page, email, name);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(organisation);
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const org = page.url().replace(/\/home$/, "");
  return { org, api: `/api/orgs/${org.split("/").at(-1)}` };
}
