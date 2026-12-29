/** The shared library from upload to the canvas, against the real backend. */
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { film, png, svg, upload } from "./asset-files.ts";
import { canvas } from "./helpers.ts";
import { look } from "./look.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const SHOTS = "../../.tmp/business-library";
mkdirSync(SHOTS, { recursive: true });
const EMAIL = `library-${Date.now().toString(36)}@example.com`;
const PASSWORD = "correct horse battery";

const pickFromLibrary = async (page: Page) => {
  await page.getByRole("button", { name: "From library…" }).click();
  return page.getByRole("dialog", { name: "Add from the library" });
};

test("upload, sort, find and put on the page, and save something back", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.addInitScript(() => {
    const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
    w.showSaveFilePicker = undefined;
    w.showOpenFilePicker = undefined;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await dialog.getByRole("textbox", { name: "Email" }).fill(EMAIL);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/#/b/new");
  await page.getByRole("textbox", { name: "Name" }).fill("Harbour House");
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const orgUrl = page.url().replace(/\/home$/, "");

  await test.step("several files get a tag, a folder and a star at once", async () => {
    await page.goto(`${orgUrl}/resources`);
    await page.getByRole("button", { name: "New folder" }).click();
    await dialog.getByRole("textbox", { name: "Name" }).fill("Brand");
    await dialog.getByRole("button", { name: "Create folder" }).click();
    await page
      .getByTestId("library-upload")
      .setInputFiles([
        upload("Pier.png", png(480, 320, [20, 80, 150], [240, 190, 120]), "image/png"),
        upload("Sail.png", png(400, 400, [230, 230, 220], [200, 40, 40]), "image/png"),
        upload("Mark.svg", svg("#0b7285"), "image/svg+xml"),
      ]);
    const row = (name: string) => page.getByRole("row", { name });
    await expect(row("Mark.svg")).toBeVisible();
    await expect(row("Pier.png")).toBeVisible();
    for (const name of ["Pier.png", "Mark.svg"]) {
      await row(name).focus();
      await row(name).press("Space");
    }
    const bar = page.getByRole("toolbar", { name: "Selected files" });
    await expect(bar.getByText("2 selected")).toBeVisible();
    await bar.getByRole("button", { name: "Favourite" }).click();
    await page.screenshot({ path: `${SHOTS}/selected.png` });
    await bar.getByRole("button", { name: "Tags" }).click();
    await dialog.getByRole("combobox", { name: "New tag" }).fill("summer");
    await page.keyboard.press("Enter");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(bar).toBeHidden();
    await row("Pier.png").focus();
    await row("Pier.png").press("Space");
    await bar.getByRole("combobox", { name: "Move to folder" }).selectOption("Brand");
    await expect(bar).toBeHidden();
    await page.getByRole("button", { name: "Only favourites" }).click();
    await expect(page.getByRole("row")).toHaveCount(2);
    await page.getByRole("button", { name: "Only favourites" }).click();
    await page.getByRole("button", { name: "Brand", exact: true }).click();
    await expect(page.getByRole("row")).toHaveCount(1);
  });

  await test.step("a picture and a drawing go from the library onto the page", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "New project" }).first().click();
    await page.getByRole("textbox", { name: "Name" }).fill("Summer page");
    await dialog.getByRole("button", { name: "Create" }).click();
    await page.getByRole("tab", { name: "Assets" }).click();
    let picker = await pickFromLibrary(page);
    await picker.getByRole("button", { name: "summer" }).click();
    await expect(picker.getByRole("row")).toHaveCount(2);
    await picker.getByRole("combobox", { name: "Folder or collection" }).selectOption("Brand");
    await expect(picker.getByRole("row")).toHaveCount(1);
    await page.screenshot({ path: `${SHOTS}/picker.png` });
    await picker.getByRole("row", { name: "Pier.png" }).click();
    await expect(canvas(page).locator("img")).toHaveCount(1);
    picker = await pickFromLibrary(page);
    await picker.getByRole("row", { name: "Mark.svg" }).click();
    // A drawing is read into shapes that can be edited: a circle is an ellipse with two equal radii.
    await expect(canvas(page).locator('svg ellipse[rx="34"][ry="34"]')).toHaveCount(1);
    // Its tags came along.
    await page.getByRole("button", { name: "Sort and filter" }).click();
    await expect(page.getByRole("menuitem", { name: "summer" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await test.step("a file of the project goes to the library", async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload images" }).click();
    await (await chooser).setFiles(
      upload("Rope.png", png(300, 200, [120, 90, 40], [230, 210, 160]), "image/png"),
    );
    await page.getByRole("button", { name: "Asset actions for Rope" }).click();
    await page.getByRole("menuitem", { name: "Save to library…" }).click();
    await dialog.getByRole("combobox", { name: "Where" }).selectOption("Organisation-wide / Brand");
    await page.screenshot({ path: `${SHOTS}/save.png` });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByText("1 of 1 saved")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    await page.goto(`${orgUrl}/resources`);
    await expect(page.getByRole("row", { name: /^Rope/ })).toBeVisible();
    expect(
      await look(page, "business-library", { fills: ".bz-main", widths: [390, 1440] }),
    ).toEqual([]);
  });

  await test.step("the organisation stands in My assets as well", async () => {
    await page.goto("/#/assets");
    await page.getByRole("button", { name: "Organisation" }).click();
    await expect(page.getByRole("row", { name: "Sail.png" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/my-assets.png` });
  });

  // Films are taken as soon as the server's library takes them; until then it says so.
  await test.step("what the server does not take is said in words", async () => {
    await page.goto(`${orgUrl}/resources`);
    await page
      .getByTestId("library-upload")
      .setInputFiles([upload("Wide.webm", film(), "video/webm")]);
    await expect(
      page
        .getByText("That file type isn't allowed.")
        .or(page.getByRole("row", { name: "Wide.webm" })),
    ).toBeVisible();
  });
});
