/**
 * Signs in from the built Windows app to a real server, restarts it, and signs out.
 *
 *   PUBLIC_APP_URL=https://studio.example.com uv run python ../apps/studio/e2e/business-backend.py 8000
 *   pnpm --filter @rune/desktop check:sign-in
 *
 * It registers an account, so point it at a throwaway server only. The app's policy allows plain HTTP to
 * port 8000 on this computer and nowhere else. It refuses to run where Rune is already in use.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createApp, data, exe, expect, id, root } from "./app-window.mjs";

const SERVER = "http://localhost:8000";
const SITE = "https://studio.example.com/";
const work = join(root, ".tmp/desktop-sign-in");
const stored = () =>
  execFileSync("cmdkey", ["/list"], { encoding: "utf8" }).includes(`refresh-token.${id}`);

if (existsSync(data) || stored()) {
  console.error("Rune is in use on this computer. This check only runs where it is not.");
  process.exit(1);
}
// Port 8000 may be somebody's own server, and this registers an account there.
const told = await fetch(`${SERVER}/capabilities`).then((r) => r.json());
if (`${told.app_url}/` !== SITE) {
  console.error(`The server at ${SERVER} is not the one of this check. See the top of the script.`);
  process.exit(1);
}
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const { open, errors } = createApp(exe, work);
const step = (text) => console.log(text);

let current;
try {
  current = await open();
  let { page } = current;
  const dialog = page.getByRole("dialog");
  const start = page.getByRole("button", { name: "Sign in", exact: true });
  // People get the app without a word of a server (ADR-0060). It speaks of one where one is in use.
  await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
  await expect(start).toBeHidden();
  await page.evaluate((address) => {
    localStorage.setItem("rune.server", address);
    location.reload();
  }, SERVER);
  await start.click();
  await dialog.getByRole("button", { name: "Change server" }).click();
  const address = dialog.getByRole("textbox", { name: "Server address" });
  await address.fill("http://studio.example.com");
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog.getByText("Enter an address that starts with https://.")).toBeVisible();
  step("refuses a server without encryption");
  await address.fill(SERVER);
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog).toBeHidden();
  await start.click();
  await expect(dialog.getByText("Server: localhost:8000")).toBeVisible();
  await page.screenshot({ path: join(work, "1-server.png") });

  const email = `desktop-${Date.now().toString(36)}@example.com`;
  const password = "correct horse battery";
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /^Account:/ })).toBeVisible();
  if (!stored()) throw new Error("The sign-in is not in Windows Credential Manager.");
  const kept = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]),
  );
  if (/token|eyJ/i.test(kept)) throw new Error("A sign-in token is in browser storage.");
  step("signs in; the token is in Windows Credential Manager only");

  await page.evaluate(() => {
    location.hash = "#/b/new";
  });
  await page.getByRole("textbox", { name: "Name" }).fill("Fieldwork");
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const org = /#\/b\/([^/]+)/.exec(page.url())[1];

  await current.close();
  current = await open();
  page = current.page;
  await expect(page.getByRole("button", { name: /^Account:/ })).toBeVisible();
  step("still signed in after a restart");

  await page.evaluate((id) => {
    location.hash = `#/b/${id}/team`;
  }, org);
  await page.getByRole("button", { name: "Invite people" }).first().click();
  await page
    .getByRole("dialog")
    .getByRole("textbox", { name: "Email address" })
    .fill("guest@example.com");
  await page.getByRole("dialog").getByRole("button", { name: "Create invitation" }).last().click();
  const link = page.getByRole("textbox", { name: "Invitation link" }).first();
  await expect(link).toHaveValue(/#\/invite\?token=/);
  const value = await link.inputValue();
  if (!value.startsWith(`${SITE}#/invite?token=`))
    throw new Error("The link names the wrong site.");
  await page.screenshot({ path: join(work, "2-invite.png") });
  step("an invitation link names the server's site");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    location.hash = "#/";
  });

  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect.poll(stored).toBe(false);
  await current.close();
  current = await open();
  await expect(current.page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  step("signed out, also after a restart, and nothing is left in Credential Manager");
  // The browser logs these by itself: being signed out, and looking for the server under /api first.
  const real = errors.filter((e) => !/status of 401|status of 404.*\/api\/health$/.test(e));
  if (real.length) throw new Error(`Errors in the app:\n${real.join("\n")}`);
  console.log("PASSED");
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  console.error("FAILED:", error.message, errors);
  process.exitCode = 1;
} finally {
  await current?.close();
  // Only what this run made: neither existed when it started.
  rmSync(data, { recursive: true, force: true });
  if (stored()) execFileSync("cmdkey", [`/delete:refresh-token.${id}`]);
}
