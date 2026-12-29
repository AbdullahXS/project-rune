/** The editorial screens against docs/design/interface.md. */
import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 120_000 });

test("tables, linked text, parent pages and data follow the interface language", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { showOpenFilePicker: undefined });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Annual report");
  await page.getByText("Document", { exact: true }).last().click();
  await page.getByRole("combobox", { name: "Size" }).selectOption("a4");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(canvas(page).locator("section")).toHaveCSS("width", "794px", { timeout: 40_000 });
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "New parent page" }).click();
  await page
    .getByRole("region", { name: "Pages" })
    .getByRole("button", { name: /^Artboard/ })
    .first()
    .click();
  await expect(canvas(page).locator("p")).toHaveText("1");
  await inspector.getByRole("button", { name: "Baseline grid", exact: true }).click();
  await inspector.getByRole("checkbox", { name: "Baseline grid" }).check();
  const problems = await look(page, "ed-page", { widths: [390, 1024, 1440, 2560] });

  await page.getByRole("button", { name: "Tables and data" }).click();
  const panel = page.getByRole("complementary", { name: "Tables and data" });
  const chooser = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "Table from file" }).click();
  await (await chooser).setFiles({
    name: "sales.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Region,Product,Units,Revenue\nNorth,Desk lamp with a dimmer,1204,€ 48.160\nSouth,Chair,860,€ 103.200\nEast,Shelf,412,€ 28.840\nWest,Table for six,95,€ 57.000",
    ),
  });
  await expect(canvas(page).locator("tr")).toHaveCount(5);
  const data = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "Import data" }).click();
  await (await data).setFiles({
    name: "guests.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name,Table\nAda,4\nGrace,7\nLin,2"),
  });
  await expect(panel.getByText("Record 1 of 3")).toBeVisible();
  problems.push(...(await look(page, "ed-data", { widths: [390, 1024, 1440, 2560] })));
  await panel.getByRole("button", { name: /^Close/ }).click();

  await canvas(page).locator("td").first().dblclick();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(inspector.getByRole("combobox", { name: "Cell style" })).toBeAttached();
  problems.push(...(await look(page, "ed-table", { widths: [390, 1024, 1440, 2560] })));
  expect(problems.join("\n")).toBe("");
});
