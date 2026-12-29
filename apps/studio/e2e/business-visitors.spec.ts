/**
 * Visitors of a published site, against the real backend and publishing server: a contact form
 * sent without any script, its message in Studio, page views and the status check.
 */
import { expect, test } from "@playwright/test";
import { SITES } from "./business-ports.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `v${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";
const HOSTILE = `<img src=x onerror="window.pwned=1"> =SUM(1) & "quotes"`;
// The headless browser names itself a robot, and robots are not counted.
const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

test("a visitor sends a contact form and its owner reads, counts and checks", async ({ page }) => {
  // The browser downloads instead of asking where to save.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const account = page.getByRole("dialog");
  await account.getByRole("button", { name: "Create an account" }).click();
  await account.getByRole("textbox", { name: "Email" }).fill(`vic-${run}@example.com`);
  await account.getByRole("textbox", { name: /Display name/ }).fill("Vic");
  await account.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await account.getByRole("button", { name: "Create account" }).click();
  await expect(account).toBeHidden();

  await createProject(page, "Contact");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Contact form" }).click();
  const form = canvas(page).locator(".rfm");
  await expect(form.locator("textarea")).toBeDisabled();
  // The inspector renames a field; the canvas follows.
  const label = page.getByRole("textbox", { name: "Field 3" });
  await label.fill("Your words");
  await label.press("Tab");
  await expect(form).toContainText("Your words");
  await waitSaved(page);

  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Publish…" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish" });
  const address = dialog.getByRole("textbox", { name: "Address" });
  const upload = dialog.getByRole("button", { name: "Upload to cloud" });
  await expect(upload.or(address)).toBeVisible({ timeout: 30_000 });
  if (await upload.isVisible()) await upload.click();
  await address.fill(`form-${run}`);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Published · ", { timeout: 60_000 });

  // Without script: the form is plain HTML that the server wrote.
  const context = await page
    .context()
    .browser()!
    .newContext({ javaScriptEnabled: false, userAgent: AGENT });
  const visit = await context.newPage();
  const problems: string[] = [];
  visit.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
  });
  const url = `${SITES}/form-${run}/`;
  const response = await visit.goto(url);
  expect(response!.headers()["content-security-policy"]).toContain("form-action 'self'");
  await visit.getByRole("textbox", { name: "Name" }).fill("Ada");
  await visit.getByRole("textbox", { name: "Email" }).fill("ada@example.org");
  await visit.getByRole("textbox", { name: "Your words" }).fill(HOSTILE);
  // Sent within three seconds, a form is taken for a program's.
  await visit.waitForTimeout(3500);
  await visit.getByRole("button", { name: "Send" }).click();
  await expect(visit.getByText("Thank you. Your message was sent.")).toBeVisible();
  expect(problems).toEqual([]);

  await dialog.getByRole("radio", { name: "Messages" }).click();
  const messages = dialog.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(HOSTILE)).toBeVisible();
  await expect(messages.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toBe("messages.csv");
  await dialog.getByRole("button", { name: /^Delete message/ }).click();
  await expect(dialog.getByText("No messages")).toBeVisible();

  await dialog.getByRole("radio", { name: "Visits" }).click();
  const counting = dialog.getByRole("checkbox", { name: "Count page views" });
  await expect(counting).not.toBeChecked();
  await counting.click();
  await expect(counting).toBeChecked();
  await visit.goto(url);
  await visit.goto(url);
  await dialog.getByRole("radio", { name: "Site" }).click();
  await dialog.getByRole("radio", { name: "Visits" }).click();
  await expect(dialog.getByRole("row", { name: /index\.html 2$/ })).toBeVisible();

  await dialog.getByRole("radio", { name: "Status" }).click();
  await dialog.getByRole("button", { name: "Check" }).click();
  await expect(dialog.getByRole("status")).toContainText("Up · ", { timeout: 30_000 });
  await context.close();
});
