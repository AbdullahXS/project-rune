/**
 * A server that does not let everybody in, against the real backend: without an invitation nobody gets
 * an account, its link opens the door for one address, and with a rule for addresses others are refused.
 * Two more copies of the server run with these rules (business-backend.py); the page is led to them.
 */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { createAccount, newOwner, PASSWORD, photo } from "./business-helpers.ts";
import { BACKEND_PORT } from "./business-ports.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend");

const run = `i${Date.now().toString(36)}`;

/** A browser of somebody's own, whose Studio talks to the server at this port. */
async function at(browser: Browser, port: number): Promise<Page> {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    viewport: { width: 1440, height: 900 },
  });
  await context.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const url = new URL(route.request().url());
      // What stays open would never be answered this way. These pages need no live news.
      if (route.request().headers().accept?.includes("text/event-stream")) return route.abort();
      const to = `http://127.0.0.1:${port}${url.pathname.replace(/^\/api/, "")}${url.search}`;
      await route.fulfill({ response: await route.fetch({ url: to }) });
    },
  );
  return context.newPage();
}

async function askForAccount(page: Page, email: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  return dialog;
}
async function openSignUp(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create an account" }).click();
}

test("an invitation link opens a closed server, for its address only", async ({
  page,
  browser,
}) => {
  const guest = `guest-${run}@example.com`;
  await newOwner(page, `owner-${run}@example.com`, "Ada Owner", `Closed ${run}`);
  const org = page.url().replace(/\/home$/, "");
  await page.goto(`${org}/team`);
  await page.getByRole("button", { name: "Invite people" }).first().click();
  const invite = page.getByRole("dialog");
  await invite.getByRole("textbox", { name: "Email address" }).fill(guest);
  await invite.getByRole("combobox", { name: "Role" }).selectOption("viewer");
  await invite.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByRole("textbox", { name: "Invitation link" }).inputValue();

  // Without the link the door stays shut, and it says why.
  const stranger = await at(browser, BACKEND_PORT + 1);
  await openSignUp(stranger);
  const refused = await askForAccount(stranger, guest);
  await expect(refused.getByRole("alert")).toContainText("New accounts here need an invitation.");
  await photo(stranger, "sign-up-needs-invitation");

  // With it, but for somebody else's address: still shut.
  await stranger.goto(link);
  await stranger.getByRole("button", { name: "Create an account" }).click();
  const dialog = stranger.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Email" })).toHaveValue(guest);
  await askForAccount(stranger, `other-${run}@example.com`);
  await expect(dialog.getByRole("alert")).toContainText("New accounts here need an invitation.");

  // The address it was sent to gets in, and joins.
  await createAccount(stranger, guest, "Sam Guest");
  await stranger.getByRole("button", { name: "Accept invitation" }).click();
  await expect(stranger).toHaveURL(/#\/b\/[^/]+\/home$/);
  await stranger.context().close();
});

test("a server for one organisation refuses other addresses, and wants its own confirmed", async ({
  browser,
}) => {
  const page = await at(browser, BACKEND_PORT + 2);
  await openSignUp(page);
  const dialog = await askForAccount(page, `someone-${run}@example.com`);
  await expect(
    dialog.getByText("This server only takes addresses of the organisation."),
  ).toBeVisible();
  await photo(page, "sign-up-wrong-domain");
  await askForAccount(page, `ann-${run}@studio.example`);
  await expect(dialog.getByRole("alert")).toContainText("Confirm your address first");
  await page.context().close();
});
