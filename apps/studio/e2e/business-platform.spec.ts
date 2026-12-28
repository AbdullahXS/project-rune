/** Integrations, plan, setup checklist and extensions against the real backend. */
import { expect, type Page, test } from "@playwright/test";
import { look } from "./look.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend");

const run = `p${Date.now().toString(36)}`;
const problems: string[] = [];

async function audit(page: Page, name: string, fills = ".bz-main") {
  await page.waitForTimeout(800); // the live stream never goes idle
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  problems.push(...(await look(page, name, { fills })));
}

test("setup, plan, keys, webhooks, connections and an extension", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await dialog.getByRole("textbox", { name: "Email" }).fill(`${run}@example.com`);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill("Pat Platform");
  await dialog.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(`Platform ${run}`);
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const orgUrl = page.url().replace(/\/home$/, "");

  await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add a client" })).toBeVisible();
  await audit(page, "getting-started");

  await page.goto(`${orgUrl}/settings`);
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(page.getByText("Billing isn't set up on this server.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Choose|Manage billing/ })).toHaveCount(0);
  await audit(page, "settings-plan");

  await page.goto(`${orgUrl}/integrations/keys`);
  await page.getByRole("button", { name: "New key" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Reporting");
  await dialog.getByRole("group", { name: "Permissions" }).getByRole("checkbox").first().check();
  await audit(page, "new-api-key");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog.getByRole("textbox", { name: "API key" })).toHaveValue(/.{20,}/);
  const token = await dialog.getByRole("textbox", { name: "API key" }).inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(token)).toHaveCount(0);
  await audit(page, "api-keys");
  await page.getByRole("button", { name: "More for Reporting" }).click();
  await page.getByRole("menuitem", { name: "Revoke" }).click();
  await dialog.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("cell", { name: "Revoked" })).toBeVisible();

  await page.goto(`${orgUrl}/integrations/webhooks`);
  await page.getByRole("button", { name: "New webhook" }).click();
  await dialog.getByRole("textbox", { name: "URL" }).fill("https://example.com/hooks/rune");
  await dialog.getByRole("group", { name: "Events" }).getByRole("checkbox").first().check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("textbox", { name: "Signing secret" })).toHaveValue(/.{20,}/);
  await dialog.getByRole("button", { name: "Done" }).click();
  await audit(page, "webhooks");
  await page.getByRole("button", { name: /More for https/ }).click();
  await page.getByRole("menuitem", { name: "Send test" }).click();
  await expect(dialog.getByRole("button", { name: /Redeliver/ })).toBeVisible();
  await audit(page, "webhook-deliveries");
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("switch", { name: /Send to/ }).click();
  await expect(page.getByRole("switch", { name: /Send to/ })).not.toBeChecked();

  await page.goto(`${orgUrl}/integrations/connections`);
  await page.getByRole("button", { name: "Set up Slack" }).click();
  await dialog
    .getByLabel("Incoming webhook address")
    .fill("https://hooks.slack.com/services/T000/B000/abcdefghijklmnop");
  await dialog.getByRole("group", { name: "Events" }).getByRole("checkbox").first().check();
  await audit(page, "connect-slack");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Edit Slack" }).click();
  // A saved secret is never sent back.
  await expect(dialog.getByLabel(/Incoming webhook address \(saved/)).toHaveValue("");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Set up Single sign-on" })).toBeVisible();
  await audit(page, "connections");
  await page.getByRole("button", { name: "More for Slack" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("button", { name: "Set up Slack" })).toBeVisible();

  await page.goto(`${orgUrl}/integrations`);
  await audit(page, "extensions-available");
  await page.getByRole("button", { name: "Install Jobs due report" }).click();
  await expect(dialog.getByRole("list", { name: "Permissions" })).toContainText("Read jobs");
  await audit(page, "extension-consent");
  await dialog.getByRole("button", { name: "Accept and install" }).click();
  await page.getByRole("button", { name: "Open Jobs due report" }).click();
  const frame = page.locator('iframe[title="Jobs due report"]');
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  await expect(page.frameLocator('iframe[title="Jobs due report"]').locator("body")).toContainText(
    /due|attention/,
    { timeout: 30_000 },
  );
  await audit(page, "extension-open");

  expect(problems.join("\n")).toBe("");
});
