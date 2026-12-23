/**
 * The agency journey against the real backend, then an accessibility pass and screenshots of each
 * screen. Run with e2e/business.playwright.config.ts.
 */
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import { canvas, insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const run = Date.now().toString(36);
const PASSWORD = "correct horse battery";
const OWNER = `owner-${run}@example.com`;
const GUEST = `guest-${run}@example.com`;

const disablePickers = () => {
  const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
  w.showSaveFilePicker = undefined;
  w.showOpenFilePicker = undefined;
};

/** A real PNG drawn by the browser. */
const png = async (page: Page, colour: string) =>
  Buffer.from(
    await page.evaluate((fill) => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d") as CanvasRenderingContext2D;
      g.fillStyle = fill;
      g.fillRect(0, 0, 240, 160);
      g.fillStyle = "#ffd166";
      g.beginPath();
      g.arc(150, 80, 56, 0, Math.PI * 2);
      g.fill();
      return c.toDataURL("image/png").split(",")[1] as string;
    }, colour),
    "base64",
  );

const problems: string[] = [];

/** axe (serious and critical) plus screenshots, in both themes at desktop and phone widths. */
async function audit(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Loading…")).toHaveCount(0);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      // Let colour transitions finish, or contrast is measured mid-fade.
      await page.waitForTimeout(250);
      await page.screenshot({
        path: `../../.tmp/business-screens/${name}-${theme}-${width}.png`,
      });
      if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axePath });
      const found = await page.evaluate(async () => {
        const { axe } = window as unknown as { axe: typeof import("axe-core") };
        const r = await axe.run(document, { resultTypes: ["violations"] });
        return r.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => {
            const where = v.nodes
              .slice(0, 3)
              .map((n) => `${n.html.slice(0, 120)} ${n.any[0]?.message ?? ""}`);
            return `${v.id}: ${where.join(" | ")}`;
          });
      });
      problems.push(...found.map((f) => `${name} ${theme} ${width}: ${f}`));
      const overflow = await page.evaluate(() => {
        const main = document.querySelector(".bz-main") ?? document.body;
        return Math.max(
          main.scrollWidth - main.clientWidth,
          document.body.scrollWidth - window.innerWidth,
        );
      });
      if (overflow > 1)
        problems.push(`${name} ${theme} ${width}: scrolls sideways by ${overflow}px`);
    }
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function register(page: Page, email: string, name: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill(name);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

const nav = (page: Page, name: string) =>
  page.getByRole("navigation", { name: /Organisation|Sections|Main/ }).getByRole("link", { name });

const section = async (page: Page, orgUrl: string, id: string) => {
  await page.goto(`${orgUrl}/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};

async function uploadToLibrary(page: Page, workspace: string, file: string, colour: string) {
  await page.getByRole("combobox", { name: "Workspace" }).selectOption({ label: workspace });
  await expect(page.getByText(`Uploads go to ${workspace}.`)).toBeVisible();
  await page.getByTestId("library-upload").setInputFiles({
    name: file,
    mimeType: "image/png",
    buffer: await png(page, colour),
  });
  await expect(
    page.getByRole("row", { name: file }).or(page.getByText(file).first()),
  ).toBeVisible();
  await expect(page.getByText("Uploaded", { exact: false }).last()).toBeVisible();
}

test("an agency works with a client, and the client sees only their own work", async ({
  page,
  browser,
}) => {
  await page.addInitScript(disablePickers);

  await test.step("register and create an agency", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Create an account" }).click();
    await register(page, OWNER, "Ada Owner");
    await page.getByRole("button", { name: "Organisations" }).click();
    await expect(page.getByRole("heading", { name: "Set up your organisation" })).toBeVisible();
    await audit(page, "new-organisation");
    await page.getByRole("textbox", { name: "Name" }).fill("Northwind Studio");
    await page.getByRole("combobox", { name: "Kind" }).selectOption("agency");
    await page.getByRole("button", { name: "Create organisation" }).click();
    await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  });
  const orgUrl = page.url().replace(/\/home$/, "");

  await test.step("add two clients, each with a workspace", async () => {
    for (const [client, workspace] of [
      ["Harbor Coffee", "Harbor site"],
      ["Quiet Ledger", "Ledger rebrand"],
    ] as const) {
      await section(page, orgUrl, "clients");
      await page.getByRole("button", { name: "New client" }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(client);
      await dialog.getByRole("textbox", { name: "Contact name" }).fill("Sam Rivera");
      await dialog.getByRole("button", { name: "Create client" }).click();
      await expect(page.getByRole("heading", { level: 1, name: client })).toBeVisible();
      await page.getByRole("button", { name: "New workspace" }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill(workspace);
      await dialog.getByRole("button", { name: "Create workspace" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(workspace).first()).toBeVisible();
    }
  });

  let link = "";
  await test.step("invite the client as a guest of one workspace", async () => {
    await section(page, orgUrl, "team");
    await page.getByRole("button", { name: "Invite people" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Email address" }).fill(GUEST);
    await dialog.getByRole("combobox", { name: "Role" }).selectOption("guest");
    await dialog.getByRole("checkbox", { name: "Harbor site" }).check();
    await dialog.getByRole("button", { name: "Create invitation" }).click();
    link = await page.getByRole("textbox", { name: "Invitation link" }).inputValue();
    expect(link).toContain("#/invite?token=");
    await page.getByRole("button", { name: "Done" }).click();
  });

  const guestContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guest = await guestContext.newPage();
  await test.step("accept the invitation in another browser", async () => {
    await guest.goto(link);
    await expect(guest.getByRole("heading", { name: "Join Northwind Studio" })).toBeVisible();
    await audit(guest, "invitation");
    await guest.getByRole("button", { name: "Create an account" }).click();
    await register(guest, GUEST, "Sam Rivera");
    await guest.getByRole("button", { name: "Accept invitation" }).click();
    await expect(guest).toHaveURL(/#\/b\/[^/]+\/home$/);
  });

  await test.step("upload a file to each client's workspace", async () => {
    await section(page, orgUrl, "resources");
    await uploadToLibrary(page, "Harbor site", "harbor-mark.png", "#3d5afe");
    await uploadToLibrary(page, "Ledger rebrand", "ledger-mark.png", "#0a7d4f");
  });

  await test.step("create a project, add an image and let it sync", async () => {
    await section(page, orgUrl, "projects");
    await page.getByRole("button", { name: "New project" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name" }).fill("Harbor landing");
    await dialog
      .getByRole("combobox", { name: "Workspace" })
      .selectOption({ label: "Harbor site" });
    await dialog.getByRole("button", { name: "Create and open" }).click();
    await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
    await insertSection(page, PATTERNS.hero);
    await page.getByRole("tab", { name: "Assets" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload images" }).click();
    await (await chooser).setFiles({
      name: "sun.png",
      mimeType: "image/png",
      buffer: await png(page, "#d9480f"),
    });
    await page.getByRole("button", { name: /^Insert sun/ }).click();
    await expect(canvas(page).locator("img")).toHaveAttribute("src", /^blob:/);
    await expect(page.getByText("Synced", { exact: true })).toBeVisible({ timeout: 30_000 });
  });

  await test.step("open it in a fresh browser with the image intact", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const fresh = await context.newPage();
    await fresh.goto("/");
    await fresh.getByRole("button", { name: "Sign in" }).click();
    const dialog = fresh.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Email" }).fill(OWNER);
    await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await dialog.getByRole("button", { name: "Sign in" }).click();
    await expect(dialog).toBeHidden();
    await section(fresh, orgUrl, "projects");
    await fresh.getByRole("button", { name: "Open Harbor landing" }).click();
    const img = canvas(fresh).locator("img");
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
      .toBe(240);
    await context.close();
  });

  await test.step("the guest sees only that client's work", async () => {
    await guest.reload();
    await expect(nav(guest, "Projects")).toBeVisible();
    await expect(nav(guest, "Clients")).toHaveCount(0);
    await expect(nav(guest, "Team")).toHaveCount(0);
    await section(guest, orgUrl, "projects");
    await expect(guest.getByText("Harbor landing")).toBeVisible();
    await section(guest, orgUrl, "resources");
    await expect(guest.getByText("harbor-mark.png")).toBeVisible();
    await expect(guest.getByText("ledger-mark.png")).toHaveCount(0);
    await expect(guest.getByText("Ledger rebrand")).toHaveCount(0);
    await section(guest, orgUrl, "clients");
    await expect(guest.getByText("Quiet Ledger")).toHaveCount(0);
    await audit(guest, "guest-clients-refused");
    await section(guest, orgUrl, "home");
    await audit(guest, "guest-home");
  });
  await guestContext.close();

  await test.step("accessibility and screenshots of every screen", async () => {
    for (const id of ["home", "projects", "resources", "clients", "team", "settings"]) {
      await section(page, orgUrl, id);
      await audit(page, id);
    }
    await section(page, orgUrl, "resources");
    await page.getByText("harbor-mark.png").click();
    await page.getByText("harbor-mark.png").first().press("Enter");
    await expect(page.getByRole("complementary", { name: /Details of/ })).toBeVisible();
    await audit(page, "resource-detail");
    await section(page, orgUrl, "clients");
    await page.getByRole("link", { name: "Harbor Coffee" }).click();
    await audit(page, "client-detail");
    for (const tab of ["profile", "security", "data"]) {
      await page.goto(`/#/b/account/${tab}`);
      await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
      await audit(page, `account-${tab}`);
    }
    await page.goto("/#/forgot-password");
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await audit(page, "forgot-password");
  });

  expect(problems.join("\n")).toBe("");
});
