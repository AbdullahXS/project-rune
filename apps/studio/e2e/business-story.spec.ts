/**
 * The whole story against the real backend: a client asks, the agency produces, reviews through a
 * link, delivers, and a second client sees none of it.
 */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { insertSection, PATTERNS } from "./helpers.ts";
import { look } from "./look.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend");

const run = `s${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";
const OWNER = `owner-${run}@example.com`;
const CLIENT = `sam-${run}@example.com`;
const OTHER = `lee-${run}@example.com`;
const problems: string[] = [];

/** docs/design/interface.md at every size, both themes. Portals and gates name their own root. */
async function audit(page: Page, name: string, fills = ".bz-main") {
  await page.waitForTimeout(800); // the live stream never goes idle
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  problems.push(...(await look(page, name, { fills })));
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
  // Going to the address already shown would not ask the server again.
  if (page.url().endsWith(url)) await page.reload();
  else await page.goto(url);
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

test.describe.configure({ mode: "serial" });

let page: Page;
let client: Page;
let other: Page;
let orgUrl = "";
let requestUrl = "";
let jobUrl = "";
let reviewLink = "";
let secondLink = "";
let deliveryLink = "";
let deliveryUrl = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    baseURL: test.info().project.use.baseURL as string,
    acceptDownloads: true,
  });
  page = await context.newPage();
});
test.afterAll(async () => {
  for (const p of [page, client, other]) await p?.context().close();
});
test.afterEach(() => {
  expect(problems.splice(0).join("\n")).toBe("");
});

test("an agency, two clients and their contacts", async ({ browser }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await register(page, OWNER, "Ada Owner");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Northwind Story");
  await page.getByRole("combobox", { name: "Kind" }).selectOption("agency");
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  orgUrl = page.url().replace(/\/home$/, "");
  await addClient(page, orgUrl, "Harbor Coffee", "Harbor site");
  await addClient(page, orgUrl, "Quiet Ledger", "Ledger rebrand");
  client = await guestOf(browser, page, orgUrl, CLIENT, "Sam Rivera", "Harbor site");
  other = await guestOf(browser, page, orgUrl, OTHER, "Lee Other", "Ledger rebrand");
});

test("the client submits a request with a brief and an attachment", async () => {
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
  await audit(client, "new-request");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(client.getByRole("heading", { level: 1, name: "Spring launch page" })).toBeVisible();
  await expect(client.getByText("notes.pdf")).toBeVisible();
  requestUrl = client.url();
  await audit(client, "request-client");
});

test("the agency triages, accepts and assigns", async () => {
  await open(page, `${orgUrl}/home`);
  await expect(page.getByRole("link", { name: "Spring launch page" })).toBeVisible();
  await open(page, `${orgUrl}/production/requests`);
  await audit(page, "requests");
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
  await page.getByRole("textbox", { name: "New task" }).press("Enter");
  await page.getByRole("checkbox", { name: /Draft the hero/ }).check();
  await page.getByRole("textbox", { name: "Write to the team" }).fill("Starting today.");
  await page.getByRole("button", { name: "Post" }).click();
  await expect(page.getByText("Starting today.")).toBeVisible();
});

test("a project is made, edited and synced", async () => {
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Open in Studio" }).click();
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
  await insertSection(page, PATTERNS.hero);
  await expect(page.getByText("Synced", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Request review" })).toBeVisible();
  await open(page, jobUrl);
  await audit(page, "job");
});

test("a review is opened and the link issued", async () => {
  await page.getByRole("button", { name: "Start review" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /^Clients/ }).fill(`Sam Rivera <${CLIENT}>`);
  await audit(page, "start-review");
  await dialog.getByRole("button", { name: "Start review" }).click();
  reviewLink = await issuedLink(page);
  expect(reviewLink).toContain("#/share?token=");
});

test("the client asks for changes through the link", async ({ browser }) => {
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
  await audit(phone, "portal-review", ".sp main");
  await phone.getByRole("button", { name: "Request changes" }).click();
  await expect(phone.getByText("your request for changes is recorded")).toBeVisible();
  await phone.context().close();
});

test("the agency answers and opens a new round", async () => {
  await open(page, jobUrl);
  await expect(page.getByRole("combobox", { name: /Status of/ })).toHaveValue("changes_requested");
  await page.getByRole("link", { name: "Spring launch page review" }).click();
  await expect(page.getByText("Can the headline be warmer?")).toBeVisible();
  await page.getByRole("button", { name: "Reply" }).click();
  await page.getByRole("textbox", { name: /Reply to/ }).fill("Done in round two.");
  await page.getByRole("button", { name: "Reply" }).last().click();
  await expect(page.getByText("Done in round two.")).toBeVisible();
  await page.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await audit(page, "review");
  await page.getByRole("button", { name: "New round" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start round" }).click();
  secondLink = await issuedLink(page);
  await expect(page.getByText("round 2", { exact: false }).first()).toBeVisible();
  await page.getByRole("combobox", { name: "Compare with" }).selectOption({ label: "Round 1" });
  await expect(page.getByRole("heading", { name: /^Round 1/ })).toBeVisible();
  await audit(page, "compare");
});

test("the client approves", async ({ browser }) => {
  const phone = await portal(browser, secondLink);
  await phone.getByRole("button", { name: "Approve" }).click();
  await expect(phone.getByText("Your approval is recorded")).toBeVisible();
  await audit(phone, "portal-approved", ".sp main");
  await phone.context().close();
});

test("files are rendered, checked and sent with a manifest", async () => {
  await open(page, jobUrl);
  await expect(page.getByRole("combobox", { name: /Status of/ })).toHaveValue("approved");
  await page.getByRole("button", { name: "New delivery" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("naming-preview")).toContainText("Harbor Coffee_");
  await audit(page, "new-delivery");
  await dialog.getByRole("button", { name: "Create delivery" }).click();
  await expect(page.getByRole("heading", { name: "Add files" })).toBeVisible();
  deliveryUrl = page.url();
  await page
    .getByRole("combobox", { name: "Project" })
    .selectOption({ label: "Spring launch page" });
  await expect(page.getByText(/Approved in round 2/)).toBeVisible();
  // A preset brings back the format and sizes it was saved with.
  const size = (name: string) => page.getByRole("checkbox", { name, exact: true });
  await size("2x").check();
  await size("1x").uncheck();
  await page.getByText("Save preset", { exact: true }).click();
  await page.getByRole("textbox", { name: "Preset name" }).fill("Sharp pictures");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // The first preset brings its menu, which moves the sizes down.
  await expect(page.getByRole("combobox", { name: "Export preset" })).toBeVisible();
  await size("1x").check();
  await size("2x").uncheck();
  await page
    .getByRole("combobox", { name: "Export preset" })
    .selectOption({ label: "Sharp pictures" });
  await expect(size("2x")).toBeChecked();
  await expect(size("1x")).not.toBeChecked();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Files (1)" })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText(/· Approved/)).toBeVisible();
  await audit(page, "delivery-draft");
  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("button", { name: "Send…" }).click();
  await dialog.getByRole("textbox", { name: "Recipients" }).fill(`Sam Rivera <${CLIENT}>`);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  deliveryLink = await issuedLink(page);
  await expect(page.getByRole("button", { name: "Download all" })).toBeEnabled({
    timeout: 60_000,
  });
  for (const column of ["File name", "Format", "Dimensions", "Project", "Approval", "Delivered"]) {
    await expect(page.getByRole("columnheader", { name: column })).toBeVisible();
  }
});

test("the client downloads and confirms", async ({ browser }) => {
  const phone = await portal(browser, deliveryLink);
  const all = phone.waitForEvent("download");
  await phone.getByRole("button", { name: "Download everything (.zip)" }).click();
  expect((await all).suggestedFilename()).toContain(".zip");
  const one = phone.waitForEvent("download");
  await phone.getByRole("button", { name: /^Download .*\.png$/ }).click();
  expect((await one).suggestedFilename()).toContain(".png");
  await phone.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(phone.getByText(/Receipt confirmed on/)).toBeVisible();
  await audit(phone, "portal-delivery", ".sp main");
  await phone.context().close();
});

test("the records are right", async () => {
  await open(page, deliveryUrl);
  await expect(page.getByText(/Confirmed receipt by Sam Rivera/)).toBeVisible();
  await expect(page.getByText(/Downloaded/).first()).toBeVisible();
  await audit(page, "delivery-sent");
  await open(page, jobUrl);
  await expect(page.getByRole("combobox", { name: /Status of/ })).toHaveValue("delivered");
  await open(page, `${orgUrl}/projects`);
  await page.getByRole("button", { name: "More for Spring launch page" }).click();
  await page.getByRole("menuitem", { name: "Connected work" }).click();
  const links = page.getByRole("dialog");
  await expect(links.getByRole("link", { name: "Harbor Coffee" })).toBeVisible();
  await expect(links.getByRole("link", { name: /final files/ })).toBeVisible();
  await audit(page, "project-links");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: /^Search/ }).fill("Spring");
  await expect(
    page.getByRole("listbox", { name: "Results" }).getByRole("option").first(),
  ).toBeVisible();
  await audit(page, "search");
  await page.keyboard.press("Escape");
});

test("the other screens", async () => {
  await open(page, `${orgUrl}/production`);
  await expect(page.locator(".bz-main").getByText("Spring launch page").first()).toBeVisible();
  await audit(page, "queue");
  await open(page, `${orgUrl}/production/board`);
  await expect(page.locator(".bz-main").getByText("Spring launch page").first()).toBeVisible();
  await audit(page, "board");
  await open(page, `${orgUrl}/production/workload`);
  await audit(page, "workload");
  await open(page, `${orgUrl}/production/procedures`);
  await page.getByRole("button", { name: "New procedure" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Monthly report");
  await dialog.getByRole("textbox", { name: "Job title" }).fill("Report {month}");
  await audit(page, "new-procedure");
  await dialog.getByRole("button", { name: "Save procedure" }).click();
  await page.getByRole("button", { name: "Run Monthly report now" }).click();
  await expect(page.getByRole("button", { name: "Edit job" })).toBeVisible();
  await open(page, `${orgUrl}/reviews`);
  await audit(page, "reviews");
  await open(page, `${orgUrl}/deliveries`);
  await audit(page, "deliveries");
  await open(page, `${orgUrl}/home`);
  await audit(page, "home");
  await page.goto("/#/b/account/notifications");
  await expect(page.getByRole("columnheader", { name: "Email" })).toBeVisible();
  await audit(page, "notifications");
});

test("a dead link says so", async ({ browser }) => {
  const phone = await portal(browser, `${orgUrl.split("#")[0]}#/share?token=nothing-here`);
  await expect(phone.getByRole("heading", { name: "This link isn't available" })).toBeVisible();
  await audit(phone, "portal-unavailable", ".sp main");
  await phone.context().close();
});

test("the second client sees none of it", async () => {
  await open(other, `${orgUrl}/home`);
  await expect(other.getByText("Spring launch")).toHaveCount(0);
  for (const section of ["production", "reviews", "projects"]) {
    await open(other, `${orgUrl}/${section}`);
    await other.waitForTimeout(800);
    await expect(other.getByText("Spring launch")).toHaveCount(0);
  }
  for (const url of [requestUrl, jobUrl, deliveryUrl]) {
    await other.goto(url);
    await other.waitForTimeout(800);
    await expect(other.getByText("Spring launch")).toHaveCount(0);
    await expect(other.getByText("Harbor")).toHaveCount(0);
  }
});
