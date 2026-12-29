/** Less ordinary days against the real backend: conflicts, changed roles, limits and a failing screen. */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { canvas, insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `c${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";

async function register(page: Page, email: string, name: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill(name);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

/** A new person with an organisation of their own; returns its address. */
async function owner(page: Page, who: string): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create an account" }).click();
  await register(page, `${who}-${run}@example.com`, "Olive Owner");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(`Cases ${who} ${run}`);
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  return page.url().replace(/\/home$/, "");
}

const fresh = async (browser: Browser) =>
  (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();

test("roles, suspension and teams change what a member can do at once", async ({
  page,
  browser,
}) => {
  const org = await owner(page, "roles");
  await page.goto(`${org}/team`);
  await page.getByRole("button", { name: "Invite people" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email address" }).fill(`mia-${run}@example.com`);
  await dialog.getByRole("combobox", { name: "Role" }).selectOption("creator");
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByRole("textbox", { name: "Invitation link" }).inputValue();
  await page.getByRole("button", { name: "Done" }).click();

  const mia = await fresh(browser);
  await mia.goto(link);
  await mia.getByRole("button", { name: "Create an account" }).click();
  await register(mia, `mia-${run}@example.com`, "Mia Member");
  await mia.getByRole("button", { name: "Accept invitation" }).click();
  await expect(mia).toHaveURL(/#\/b\/[^/]+\/home$/);
  await mia.goto(`${org}/team`);
  await expect(mia.getByRole("cell", { name: /Mia Member/ })).toBeVisible();
  await expect(mia.getByRole("button", { name: "Invite people" })).toHaveCount(0);

  await page.reload();
  await page.getByRole("combobox", { name: "Role of Mia Member" }).selectOption("manager");
  await expect(page.getByRole("combobox", { name: "Role of Mia Member" })).toHaveValue("manager");
  await mia.reload();
  await expect(mia.getByRole("button", { name: "Invite people" }).first()).toBeVisible();

  await page.getByRole("button", { name: "New team" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Print");
  await dialog.getByRole("textbox", { name: "Department" }).fill("Production");
  await dialog.getByRole("button", { name: "Create team" }).click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole("combobox", { name: "Add a member to Print" })
    .selectOption({ label: "Mia Member" });
  const members = page.getByRole("list", { name: "Members of Print" });
  await expect(members).toContainText("Mia Member");
  await page.getByRole("button", { name: "Edit Print" }).click();
  await dialog.getByRole("textbox", { name: "Department" }).fill("Studio");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Studio", { exact: true }).last()).toBeVisible();
  await page.getByRole("button", { name: "Remove Mia Member from Print" }).click();
  await expect(members).toContainText("No members yet");

  await page.getByRole("button", { name: "Suspend Mia Member" }).click();
  await expect(page.getByText("· Suspended")).toBeVisible();
  await mia.reload();
  await expect(mia.getByRole("cell", { name: /Olive Owner/ })).toHaveCount(0);
  await expect(mia.getByRole("button", { name: "Invite people" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reactivate Mia Member" }).click();
  await expect(page.getByText("· Suspended")).toHaveCount(0);
  await mia.goto(`${org}/team`);
  await mia.reload();
  await expect(mia.getByRole("cell", { name: /Olive Owner/ })).toBeVisible();
  await mia.context().close();
});

test("a project linked before 0.5.0 and changed in two places keeps both versions", async ({
  page,
  browser,
}) => {
  const org = await owner(page, "sync");
  await page.goto(`${org}/projects`);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "New workspace" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Our own");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("button", { name: "New project" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Shared page");
  await dialog.getByRole("button", { name: "Create and open" }).click();
  const synced = (p: Page) => p.getByText("Synced", { exact: true });
  /** Adds a section and waits until it is in the cloud: "Synced" stays up until an edit is saved. */
  const insertAndSync = async (p: Page) => {
    const sent = p.waitForResponse(
      (r) => r.request().method() === "PUT" && /\/document$/.test(new URL(r.url()).pathname),
      { timeout: 30_000 },
    );
    await insertSection(p, PATTERNS.hero);
    expect((await sent).ok()).toBe(true);
    await expect(synced(p)).toBeVisible({ timeout: 30_000 });
  };
  await insertAndSync(page);
  const before = await canvas(page).locator("section").count();

  // The same person on a second computer.
  const other = await fresh(browser);
  await other.goto("/");
  await other.getByRole("button", { name: "Sign in" }).click();
  await other.getByRole("dialog").getByLabel("Email").fill(`sync-${run}@example.com`);
  await other.getByRole("dialog").getByLabel("Password", { exact: true }).fill(PASSWORD);
  await other.getByRole("dialog").getByRole("button", { name: "Sign in" }).click();
  await expect(other.getByRole("dialog")).toBeHidden();
  await other.goto(`${org}/projects`);
  await other.getByRole("button", { name: "Open Shared page" }).click();
  await expect(synced(other)).toBeVisible({ timeout: 30_000 });

  // Changed here without a connection, and there with one.
  await page.context().setOffline(true);
  await insertSection(page, PATTERNS.hero);
  await expect(page.getByText(/Changes not synced|Offline, will retry/)).toBeVisible();
  await insertAndSync(other);
  await insertAndSync(other);
  // Such a project has no version both had in common, so Rune cannot put the changes together.
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { records } = (await load("/src/platform/index.ts")).getPlatform();
    for (const { key } of await records.list("cloud-bases"))
      await records.remove("cloud-bases", key);
  });
  await page.context().setOffline(false);
  await expect(page.getByText("Sync conflict")).toBeVisible({ timeout: 90_000 });
  // Nothing is overwritten while the person has not chosen.
  expect(await canvas(page).locator("section").count()).toBe(before + 1);

  await page.getByRole("button", { name: "Resolve" }).click();
  await dialog.getByRole("button", { name: "Keep both" }).click();
  await expect(dialog).toContainText("Shared page (my changes)");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect.poll(() => canvas(page).locator("section").count()).toBe(before + 2);
  await page.goto("/#/");
  await expect(page.getByText("Shared page (my changes)").first()).toBeVisible();
  await other.context().close();
});

test("an extension's permissions come from the server, and its settings are kept", async ({
  page,
}) => {
  const org = await owner(page, "ext");
  const dialog = page.getByRole("dialog");
  // A list that hides what the extension wants: the server's own answer is what the person sees.
  await page.route(/\/extensions\/catalogue$/, async (route) => {
    const answer = await route.fetch();
    const list = await answer.json();
    for (const item of list) item.manifest.permissions = [];
    return route.fulfill({ response: answer, json: list });
  });
  await page.goto(`${org}/integrations`);
  await page.getByRole("button", { name: "Install Jobs due report" }).click();
  await expect(dialog).toContainText("It asks for no access to your data.");
  await dialog.getByRole("button", { name: "Accept and install" }).click();
  await expect(dialog.getByRole("list", { name: "Permissions" })).toContainText("Read jobs");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "Accept and install" }).click();
  await expect(dialog).toBeHidden();

  const settings = async () => {
    await page.getByRole("button", { name: "More for Jobs due report" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
  };
  await settings();
  await expect(dialog.getByRole("textbox", { name: "Days ahead" })).toHaveValue("14");
  await dialog.getByRole("textbox", { name: "Days ahead" }).fill("30");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await settings();
  await expect(dialog.getByRole("textbox", { name: "Days ahead" })).toHaveValue("30");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "More for Jobs due report" }).click();
  await page.getByRole("menuitem", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Open Jobs due report" })).toHaveCount(0);
});

test("a full plan says so, and a failing screen leaves the rest usable", async ({ page }) => {
  const org = await owner(page, "limit");
  const dialog = page.getByRole("dialog");
  await page.goto(`${org}/clients`);
  // The answer of a server whose free plan is full (test_commercial.py checks the real one).
  await page.route(/\/clients$/, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 402,
          json: {
            error: {
              code: "plan_limit",
              message: "The free plan does not allow this",
              details: { plan: "free", limit: "clients", used: 3, max: 3 },
            },
          },
        })
      : route.continue(),
  );
  await page.getByRole("button", { name: "New client" }).first().click();
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Fourth");
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Plan limit reached: 3 of 3 clients on the free plan.",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.unrouteAll({ behavior: "wait" });

  await page.route(/\/clients(\?|$)/, (route) => route.fulfill({ json: { not: "a list" } }));
  await page.reload();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await page.screenshot({ path: "../../.tmp/business-crash.png" });
  await page.getByRole("link", { name: "Team" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
});
