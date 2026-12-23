/** The queue pages, and cards move on the board, against the real backend. */
import { expect, type Page, test } from "@playwright/test";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend");

const run = `b${Date.now().toString(36)}`;

async function register(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await dialog.getByRole("textbox", { name: "Email" }).fill(`${run}@example.com`);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill("Bo Board");
  await dialog.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

test("the queue loads page by page and a card moves on the board", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(`Board ${run}`);
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const orgUrl = page.url().replace(/\/home$/, "");
  const orgId = orgUrl.split("/").pop() as string;

  await page.goto(`${orgUrl}/clients`);
  await page.getByRole("button", { name: "New client" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Harbor");
  await dialog.getByRole("button", { name: "Create client" }).click();
  await page.getByRole("button", { name: "New workspace" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Site");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog).toBeHidden();

  // Sixty jobs, made with the session the app itself is using.
  const listed = page.waitForRequest((r) => r.url().includes(`/orgs/${orgId}/workspaces`));
  await page.goto(`${orgUrl}/production`);
  await page.reload();
  const request = await listed;
  const headers = await request.allHeaders();
  const auth = { "x-rune-csrf": "1", origin: new URL(page.url()).origin };
  const base = request.url().split("/orgs/")[0];
  const spaces = await page.request.get(request.url(), { headers: auth });
  const workspace = ((await spaces.json()) as { id: string }[])[0]?.id;
  for (let i = 1; i <= 60; i++) {
    const made = await page.request.post(`${base}/orgs/${orgId}/jobs`, {
      headers: auth,
      data: {
        workspace_id: workspace,
        title: `Job ${String(i).padStart(2, "0")}`,
        due_date: `2030-01-${String((i % 27) + 1).padStart(2, "0")}`,
      },
    });
    expect(made.status()).toBe(201);
  }

  await page.reload();
  const rows = page.locator(".bz-table tbody tr");
  await expect(rows).toHaveCount(50);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(rows).toHaveCount(60);
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Order" }).selectOption("created");
  await expect(rows).toHaveCount(50);

  await page.goto(`${orgUrl}/production/board`);
  const column = (name: string) => page.getByRole("region", { name, exact: true });
  const card = (name: string) => page.locator(".bz-board li").filter({ hasText: name });
  await expect(page.locator(".bz-board li")).toHaveCount(60);
  await card("Job 07").dragTo(column("In production").getByRole("heading"));
  await expect(column("In production").getByRole("link", { name: "Job 07" })).toBeVisible();
  await page.reload();
  await expect(column("In production").getByRole("link", { name: "Job 07" })).toBeVisible();

  // A move the workflow forbids says so and leaves the card where it was.
  await card("Job 08").dragTo(column("In review").getByRole("heading"));
  await expect(page.getByRole("alert")).toContainText("can't go from");
  await expect(column("In review").getByRole("link")).toHaveCount(0);

  // The same move without a pointer.
  await page.getByRole("combobox", { name: "Status of Job 09" }).selectOption("in_production");
  await expect(column("In production").getByRole("link", { name: "Job 09" })).toBeVisible();
});
