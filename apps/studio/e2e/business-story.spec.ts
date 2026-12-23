/**
 * The whole story against the real backend: a client asks, the agency produces, reviews through a
 * link, delivers, and a second client sees none of it.
 */
import { createRequire } from "node:module";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend");

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const run = `s${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";
const OWNER = `owner-${run}@example.com`;
const CLIENT = `sam-${run}@example.com`;
const OTHER = `lee-${run}@example.com`;
const problems: string[] = [];

/** axe (serious and critical), sideways scroll and screenshots: both themes, desktop and phone. */
async function audit(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  const before = page.viewportSize() ?? { width: 1440, height: 900 };
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: theme as "dark" | "light" });
    await page.evaluate((t) => {
      if (document.querySelector(".bz")) document.documentElement.dataset.theme = t;
    }, theme);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.waitForTimeout(250);
      await page.screenshot({ path: `../../.tmp/business-screens/${name}-${theme}-${width}.png` });
      if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axePath });
      const found = await page.evaluate(async () => {
        const { axe } = window as unknown as { axe: typeof import("axe-core") };
        // The framed design is the customer's page, not our interface.
        const r = await axe.run(
          { exclude: [["iframe"]] },
          { resultTypes: ["violations"], iframes: false },
        );
        return r.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map(
            (v) =>
              `${v.id}: ${v.nodes
                .slice(0, 3)
                .map((n) => `${n.html.slice(0, 120)} ${n.any[0]?.message ?? ""}`)
                .join(" | ")}`,
          );
      });
      problems.push(...found.map((f) => `${name} ${theme} ${width}: ${f}`));
      const overflow = await page.evaluate(() => {
        const main = document.querySelector(".bz-main") ?? document.body;
        return Math.max(
          main.scrollWidth - main.clientWidth,
          document.documentElement.scrollWidth - window.innerWidth,
        );
      });
      if (overflow > 1) problems.push(`${name} ${theme} ${width}: sideways by ${overflow}px`);
    }
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => {
    if (document.querySelector(".bz")) document.documentElement.dataset.theme = "dark";
  });
  await page.setViewportSize(before);
}

async function register(page: Page, email: string, name: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill(name);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

const open = async (page: Page, url: string) => {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};

async function addClient(page: Page, orgUrl: string, client: string, workspace: string) {
  await open(page, `${orgUrl}/clients`);
  await page.getByRole("button", { name: "New client" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(client);
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(page.getByRole("heading", { level: 1, name: client })).toBeVisible();
  await page.getByRole("button", { name: "New workspace" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill(workspace);
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog).toBeHidden();
}

/** Invite a client contact as a guest of one workspace and sign them up in their own browser. */
async function guestOf(
  browser: Browser,
  page: Page,
  orgUrl: string,
  email: string,
  name: string,
  workspace: string,
) {
  await open(page, `${orgUrl}/team`);
  await page.getByRole("button", { name: "Invite people" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email address" }).fill(email);
  await dialog.getByRole("combobox", { name: "Role" }).selectOption("guest");
  await dialog.getByRole("checkbox", { name: workspace }).check();
  // Raising requests needs comment access; viewing is the default.
  await dialog.getByRole("combobox", { name: "Access to them" }).selectOption("comment");
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByRole("textbox", { name: "Invitation link" }).inputValue();
  await page.getByRole("button", { name: "Done" }).click();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guest = await context.newPage();
  await guest.goto(link);
  await guest.getByRole("button", { name: "Create an account" }).click();
  await register(guest, email, name);
  await guest.getByRole("button", { name: "Accept invitation" }).click();
  await expect(guest).toHaveURL(/#\/b\/[^/]+\/home$/);
  return guest;
}

/** The client's phone: no account, only the link. */
async function portal(browser: Browser, link: string) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The token leaves the address bar at once.
  expect(page.url()).not.toContain("token=");
  return page;
}

const issuedLink = async (page: Page) => {
  const link = await page.getByRole("textbox", { name: /^Link for / }).inputValue();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  return link;
};

test("request to delivery, with a second client who sees none of it", async ({ page, browser }) => {
  test.setTimeout(900_000);
  await page.addInitScript(() => {
    const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
    w.showSaveFilePicker = undefined;
    w.showOpenFilePicker = undefined;
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await register(page, OWNER, "Ada Owner");
  await page.getByRole("button", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Northwind Story");
  await page.getByRole("combobox", { name: "Kind" }).selectOption("agency");
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const orgUrl = page.url().replace(/\/home$/, "");
  await addClient(page, orgUrl, "Harbor Coffee", "Harbor site");
  await addClient(page, orgUrl, "Quiet Ledger", "Ledger rebrand");
  const client = await guestOf(browser, page, orgUrl, CLIENT, "Sam Rivera", "Harbor site");
  const other = await guestOf(browser, page, orgUrl, OTHER, "Lee Other", "Ledger rebrand");

  let requestUrl = "";
  await test.step("the client submits a request with a brief and an attachment", async () => {
    await open(client, `${orgUrl}/production`);
    await client.getByRole("button", { name: "New request" }).first().click();
    const dialog = client.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "What do you need?" }).fill("Spring launch page");
    await dialog.getByLabel("Category").fill("Landing page");
    await dialog
      .getByRole("textbox", { name: "Details" })
      .fill("A page for the spring roast, live before April.");
    await dialog.getByText("Creative brief").click();
    await dialog.getByRole("textbox", { name: "Objective" }).fill("Sell the spring roast");
    await dialog.getByLabel("Attachments").setInputFiles({
      name: "notes.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
    });
    await audit(client, "story-new-request");
    await dialog.getByRole("button", { name: "Send request" }).click();
    await expect(
      client.getByRole("heading", { level: 1, name: "Spring launch page" }),
    ).toBeVisible();
    await expect(client.getByText("notes.pdf")).toBeVisible();
    requestUrl = client.url();
    await audit(client, "story-request-client");
  });

  let jobUrl = "";
  await test.step("the agency triages, accepts and assigns", async () => {
    await open(page, `${orgUrl}/home`);
    await expect(page.getByRole("link", { name: "Spring launch page" })).toBeVisible();
    await open(page, `${orgUrl}/production/requests`);
    await audit(page, "story-requests");
    await page.getByRole("link", { name: "Spring launch page" }).click();
    await expect(page.getByText("Sell the spring roast")).toBeVisible();
    await page.getByRole("button", { name: "Accept" }).click();
    await expect(page.getByRole("button", { name: "Edit job" })).toBeVisible();
    jobUrl = page.url();
    await page.getByRole("button", { name: "Edit job" }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("group", { name: "Assigned to" })
      .getByRole("checkbox", { name: "Ada Owner" })
      .check();
    await dialog.getByLabel("Due date").fill("2030-04-01");
    await dialog.getByRole("button", { name: "Save job" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("textbox", { name: "New task" }).fill("Draft the hero");
    await page.getByRole("button", { name: "Add task" }).click();
    await page.getByRole("checkbox", { name: /Draft the hero/ }).check();
    await page.getByRole("textbox", { name: "Write to the team" }).fill("Starting today.");
    await page.getByRole("button", { name: "Post" }).click();
    await expect(page.getByText("Starting today.")).toBeVisible();
  });

  await test.step("a project is made, edited and synced", async () => {
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Open in Studio" }).click();
    await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
    await insertSection(page, PATTERNS.hero);
    await expect(page.getByText("Synced", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Request review" })).toBeVisible();
    await open(page, jobUrl);
    await audit(page, "story-job");
  });

  let reviewLink = "";
  await test.step("a review is opened and the link issued", async () => {
    await page.getByRole("button", { name: "Start review" }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("textbox", { name: "Clients without an account" })
      .fill(`Sam Rivera <${CLIENT}>`);
    await audit(page, "story-start-review");
    await dialog.getByRole("button", { name: "Start review" }).click();
    reviewLink = await issuedLink(page);
    expect(reviewLink).toContain("#/share?token=");
  });

  await test.step("the client asks for changes through the link", async () => {
    const phone = await portal(browser, reviewLink);
    await expect(phone.getByText("Waiting for your response")).toBeVisible();
    await phone.getByRole("button", { name: "Pin a comment" }).click();
    await phone.getByRole("button", { name: "Choose where the comment goes" }).press("Enter");
    await phone
      .getByRole("textbox", { name: "Comment on this spot" })
      .fill("Can the headline be warmer?");
    await phone.getByRole("button", { name: "Add comment" }).click();
    await expect(phone.getByRole("button", { name: "Comment 1" })).toBeVisible();
    await phone.getByRole("textbox", { name: /Note to the team/ }).fill("Warmer headline, please.");
    await audit(phone, "story-portal-review");
    await phone.getByRole("button", { name: "Request changes" }).click();
    await expect(phone.getByText("your request for changes is recorded")).toBeVisible();
    await phone.context().close();
  });

  let secondLink = "";
  await test.step("the agency answers and opens a new round", async () => {
    await open(page, jobUrl);
    await expect(page.getByRole("combobox", { name: /Status of/ })).toHaveValue(
      "changes_requested",
    );
    await page.getByRole("link", { name: "Spring launch page review" }).click();
    await expect(page.getByText("Can the headline be warmer?")).toBeVisible();
    await page.getByRole("button", { name: "Reply" }).click();
    await page.getByRole("textbox", { name: /Reply to/ }).fill("Done in round two.");
    await page.getByRole("button", { name: "Reply" }).last().click();
    await expect(page.getByText("Done in round two.")).toBeVisible();
    await page.getByRole("button", { name: "Resolve" }).click();
    await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
    await audit(page, "story-review");
    await page.getByRole("button", { name: "New round" }).click();
    secondLink = await issuedLink(page);
    await expect(page.getByText("round 2", { exact: false }).first()).toBeVisible();
    await page.getByRole("combobox", { name: "Compare with" }).selectOption({ label: "Round 1" });
    await expect(page.getByRole("heading", { name: /^Round 1/ })).toBeVisible();
    await audit(page, "story-compare");
  });

  await test.step("the client approves", async () => {
    const phone = await portal(browser, secondLink);
    await phone.getByRole("button", { name: "Approve" }).click();
    await expect(phone.getByText("Your approval is recorded")).toBeVisible();
    await audit(phone, "story-portal-approved");
    await phone.context().close();
  });

  let deliveryLink = "";
  let deliveryUrl = "";
  await test.step("files are rendered, checked and sent with a manifest", async () => {
    await open(page, jobUrl);
    await expect(page.getByRole("combobox", { name: /Status of/ })).toHaveValue("approved");
    await page.getByRole("button", { name: "New delivery" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("naming-preview")).toContainText("Harbor Coffee_");
    await audit(page, "story-new-delivery");
    await dialog.getByRole("button", { name: "Create delivery" }).click();
    await expect(page.getByRole("heading", { name: "Add files" })).toBeVisible();
    deliveryUrl = page.url();
    await page
      .getByRole("combobox", { name: "Project" })
      .selectOption({ label: "Spring launch page" });
    await expect(page.getByText(/approved in round 2/)).toBeVisible();
    await page.getByRole("button", { name: "Make and add files" }).click();
    await expect(page.getByRole("heading", { name: "Files (1)" })).toBeVisible({
      timeout: 90_000,
    });
    await expect(page.getByText(/· Approved/)).toBeVisible();
    await audit(page, "story-delivery-draft");
    await page.getByRole("button", { name: "Mark ready" }).click();
    await page.getByRole("button", { name: "Send…" }).click();
    await dialog.getByRole("textbox", { name: "Recipients" }).fill(`Sam Rivera <${CLIENT}>`);
    await dialog.getByRole("button", { name: "Send", exact: true }).click();
    deliveryLink = await issuedLink(page);
    await expect(page.getByRole("button", { name: "Download all" })).toBeEnabled({
      timeout: 60_000,
    });
    for (const column of [
      "File name",
      "Format",
      "Dimensions",
      "Project",
      "Approval",
      "Delivered",
    ]) {
      await expect(page.getByRole("columnheader", { name: column })).toBeVisible();
    }
  });

  await test.step("the client downloads and confirms", async () => {
    const phone = await portal(browser, deliveryLink);
    const all = phone.waitForEvent("download");
    await phone.getByRole("button", { name: "Download everything (.zip)" }).click();
    expect((await all).suggestedFilename()).toContain(".zip");
    const one = phone.waitForEvent("download");
    await phone.getByRole("button", { name: /^Download .*\.png$/ }).click();
    expect((await one).suggestedFilename()).toContain(".png");
    await phone.getByRole("button", { name: "Confirm receipt" }).click();
    await expect(phone.getByText(/Receipt confirmed on/)).toBeVisible();
    await audit(phone, "story-portal-delivery");
    await phone.context().close();
  });

  await test.step("the records are right", async () => {
    await open(page, deliveryUrl);
    await expect(page.getByText(/Confirmed receipt by Sam Rivera/)).toBeVisible();
    await expect(page.getByText(/Downloaded/).first()).toBeVisible();
    await audit(page, "story-delivery-sent");
    await open(page, jobUrl);
    await expect(page.getByRole("combobox", { name: /Status of/ })).toHaveValue("delivered");
    await open(page, `${orgUrl}/projects`);
    await page.getByRole("button", { name: "Connected work of Spring launch page" }).click();
    const links = page.getByRole("dialog");
    await expect(links.getByRole("link", { name: "Harbor Coffee" })).toBeVisible();
    await expect(links.getByRole("link", { name: /final files/ })).toBeVisible();
    await audit(page, "story-project-links");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: /^Search/ }).fill("Spring");
    await expect(page.getByRole("option").first()).toBeVisible();
    await audit(page, "story-search");
    await page.keyboard.press("Escape");
  });

  await test.step("the other screens", async () => {
    await open(page, `${orgUrl}/production`);
    await audit(page, "story-queue");
    await open(page, `${orgUrl}/production/board`);
    await audit(page, "story-board");
    await open(page, `${orgUrl}/production/workload`);
    await audit(page, "story-workload");
    await open(page, `${orgUrl}/production/procedures`);
    await page.getByRole("button", { name: "New procedure" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Monthly report");
    await dialog.getByRole("textbox", { name: "Job title" }).fill("Report {month}");
    await audit(page, "story-new-procedure");
    await dialog.getByRole("button", { name: "Save procedure" }).click();
    await page.getByRole("button", { name: "Run Monthly report now" }).click();
    await expect(page.getByRole("button", { name: "Edit job" })).toBeVisible();
    await open(page, `${orgUrl}/reviews`);
    await audit(page, "story-reviews");
    await open(page, `${orgUrl}/deliveries`);
    await audit(page, "story-deliveries");
    await open(page, `${orgUrl}/home`);
    await audit(page, "story-home");
    await page.goto("/#/b/account/notifications");
    await expect(page.getByRole("columnheader", { name: "Email" })).toBeVisible();
    await audit(page, "story-notifications");
  });

  await test.step("the second client sees none of it", async () => {
    await open(other, `${orgUrl}/home`);
    await expect(other.getByText("Spring launch")).toHaveCount(0);
    for (const section of ["production", "reviews", "projects"]) {
      await open(other, `${orgUrl}/${section}`);
      await other.waitForLoadState("networkidle");
      await expect(other.getByText("Spring launch")).toHaveCount(0);
    }
    for (const url of [requestUrl, jobUrl, deliveryUrl]) {
      await other.goto(url);
      await other.waitForLoadState("networkidle");
      await expect(other.getByText("Spring launch")).toHaveCount(0);
      await expect(other.getByText("Harbor")).toHaveCount(0);
    }
  });

  expect(problems.join("\n")).toBe("");
});
