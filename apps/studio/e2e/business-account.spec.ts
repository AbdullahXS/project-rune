/** Account security and library upkeep against the real backend. */
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { look } from "./look.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const EMAIL = `acct-${Date.now().toString(36)}@example.com`;
const PASSWORD = "correct horse battery";
const NEXT_PASSWORD = "staple battery horse correct";

/** RFC 6238, as an authenticator app computes it. */
function totp(secret: string, at = Date.now()): string {
  const bits = [...secret.replace(/=+$/, "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = (mac.at(-1) as number) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const problems: string[] = [];
const audit = async (page: Page, name: string) => {
  await page.waitForTimeout(800); // the live stream never goes idle
  problems.push(...(await look(page, name, { fills: ".bz-main" })));
};

async function signIn(page: Page, password: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(EMAIL);
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Sign in" }).click();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

test("library upkeep, two-factor sign-in, password change, export and deletion", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });

  await test.step("register and create an organisation", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Create an account" }).click();
    await dialog.getByRole("textbox", { name: "Email" }).fill(EMAIL);
    await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(dialog).toBeHidden();
    await page.goto("/#/b/new");
    await page.getByRole("textbox", { name: "Name" }).fill("Fieldwork");
    await page.getByRole("button", { name: "Create organisation" }).click();
    await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  });
  const orgUrl = page.url().replace(/\/home$/, "");

  await test.step("folders, collections, tags, search and delete", async () => {
    await page.goto(`${orgUrl}/resources`);
    await page.getByRole("button", { name: "New folder" }).click();
    await dialog.getByRole("textbox", { name: "Name" }).fill("Brand");
    await dialog.getByRole("button", { name: "Create folder" }).click();
    await page.getByRole("button", { name: "New collection" }).click();
    await dialog.getByRole("textbox", { name: "Name" }).fill("Launch");
    await dialog.getByRole("button", { name: "Create collection" }).click();
    await page.getByRole("button", { name: "Brand", exact: true }).click();
    await page.getByTestId("library-upload").setInputFiles([
      {
        name: "mark.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
        ),
      },
      { name: "notes.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ\x90\0") },
    ]);
    await expect(page.getByText("That file type isn't allowed.")).toBeVisible();
    await page.getByRole("row", { name: "mark.svg" }).press("Enter");
    const detail = page.getByRole("complementary", { name: /Details of/ });
    await detail.getByRole("textbox", { name: "Tags" }).fill("logo, primary");
    await detail.getByRole("button", { name: "Save details" }).click();
    await expect(detail.getByText("Saved.")).toBeVisible();
    await detail.getByRole("combobox", { name: "Add to a collection" }).selectOption("Launch");
    await detail.getByRole("button", { name: "Close details" }).click();
    await page.getByRole("button", { name: "Brand", exact: true }).click();

    await audit(page, "library-filtered");
    await page.getByRole("textbox", { name: "Filter by tag" }).fill("logo");
    await expect(page.getByRole("row", { name: "mark.svg" })).toBeVisible();
    await page.getByRole("textbox", { name: "Filter by tag" }).fill("nothing");
    await expect(page.getByText("Nothing matches")).toBeVisible();
    await page.getByRole("textbox", { name: "Filter by tag" }).fill("");
    await page.getByRole("button", { name: "Launch", exact: true }).click();
    await page.getByRole("row", { name: "mark.svg" }).press("Enter");

    await audit(page, "file-detail");
    const download = page.waitForEvent("download");
    await detail.getByRole("button", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toBe("mark.svg");
    await detail.getByRole("button", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Delete file" }).click();
    await expect(page.getByRole("row", { name: "mark.svg" })).toHaveCount(0);
  });

  let secret = "";
  let recovery = "";
  await test.step("turn on two-factor", async () => {
    await page.goto("/#/b/account/security");
    await page.getByRole("button", { name: "Set up two-factor" }).click();
    await dialog.getByLabel("Your password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("img", { name: "Two-factor setup code" })).toBeVisible();
    secret = await dialog.getByTestId("mfa-secret").innerText();
    await audit(page, "two-factor-setup");
    await dialog.getByRole("textbox", { name: "6-digit code" }).fill(totp(secret));
    await dialog.getByRole("button", { name: "Turn on" }).click();
    recovery = await dialog.getByRole("listitem").first().innerText();
    await dialog.getByRole("checkbox", { name: "I have saved these codes" }).check();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText(/On\. \d+ recovery codes left\./)).toBeVisible();
  });

  await test.step("change the password, then sign in with a second factor", async () => {
    await page.getByLabel("Current password").fill(PASSWORD);
    await page.getByLabel("New password").fill(NEXT_PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Password changed.", { exact: false })).toBeVisible();
    await page.goto("/");
    await signOut(page);
    await signIn(page, NEXT_PASSWORD);
    await expect(dialog.getByRole("heading", { name: "Two-factor sign-in" })).toBeVisible();
    // A recovery code, so the test never waits for the next 30-second step.
    await dialog.getByRole("textbox", { name: /authenticator/ }).fill(recovery);
    await dialog.getByRole("button", { name: "Verify" }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step("export the account", async () => {
    await page.goto("/#/b/account/data");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download my data" }).click();
    const file = await (await download).path();
    expect(await readFile(file, "utf8")).toContain(EMAIL);
  });

  await test.step("delete the organisation, then the account", async () => {
    await page.goto(`${orgUrl}/settings`);
    await audit(page, "settings-delete");
    await page.getByRole("button", { name: "Delete organisation" }).click();
    await dialog.getByRole("textbox").fill("Fieldwork");
    await dialog.getByRole("button", { name: /^Delete/ }).click();
    await expect(page.getByRole("heading", { name: "Set up your organisation" })).toBeVisible();
    await page.goto("/#/b/account/data");
    await page.getByRole("button", { name: "Delete account" }).click();
    await dialog.getByLabel("Your password").fill(NEXT_PASSWORD);
    await dialog.getByRole("textbox", { name: /to confirm/ }).fill("delete");
    await dialog.getByRole("button", { name: "Delete my account" }).click();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await signIn(page, NEXT_PASSWORD);
    await expect(dialog.getByRole("alert")).toBeVisible();
  });
  expect(problems.join("\n")).toBe("");
});
