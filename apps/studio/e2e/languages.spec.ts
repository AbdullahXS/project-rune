/** One page in three languages, one of them written from right to left. */
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";
import { importProject } from "./import-project.ts";
import { ARABIC, bakery, GERMAN } from "./languages-design.ts";
import { look } from "./look.ts";

test("one page in three languages: translate, switch, send to a translator, export", async ({
  page,
}) => {
  // Without the picker of the system, a file arrives as a download.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showSaveFilePicker");
    Reflect.deleteProperty(window, "showOpenFilePicker");
  });
  await page.goto("/");
  await importProject(page, bakery());
  const frame = canvas(page);
  await expect(frame.locator("h1")).toHaveText("Fresh bread");
  // Nothing about languages is in the way of a design that has one.
  await expect(page.getByRole("button", { name: /^Language:/ })).toHaveCount(0);

  const openWindow = async () => {
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: "Languages…" }).click();
  };
  await openWindow();
  const dialog = page.getByRole("dialog", { name: "Languages" });
  const add = dialog.getByRole("combobox", { name: "Add a language" });
  const list = dialog.getByRole("list", { name: /^Texts in/ });
  await add.selectOption("de");
  await expect(list.getByRole("textbox")).toHaveCount(3);
  // By keyboard, from one text to the next.
  await list.getByRole("textbox").first().focus();
  await page.keyboard.type(GERMAN["Fresh bread"]);
  await page.keyboard.press("Tab");
  await expect(list.getByRole("textbox")).toHaveCount(2);
  for (const source of ["Every morning at seven", "Order"] as const) {
    await list.getByRole("textbox", { name: `German: ${source}` }).fill(GERMAN[source]);
    await page.keyboard.press("Tab");
  }
  await expect(list).toHaveText("Everything is translated");

  // The third language is done by a translator, in a file.
  await add.selectOption("ar");
  await expect(list.getByRole("textbox")).toHaveCount(3);
  const saved = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Save for translator" }).click();
  await page.getByRole("menuitem", { name: /XLIFF/ }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("Bakery ar.xlf");
  let xliff = await readFile(await file.path(), "utf8");
  for (const [source, said] of Object.entries(ARABIC)) {
    xliff = xliff.replace(
      `<source>${source}</source>`,
      `<source>${source}</source><target>${said}</target>`,
    );
  }
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Read file" }).click();
  await (await chooser).setFiles({
    name: "Bakery ar.xlf",
    mimeType: "application/xliff+xml",
    buffer: Buffer.from(xliff),
  });
  await expect(dialog.getByRole("status")).toHaveText("3 texts read.");
  await dialog.getByRole("radio", { name: /^All/ }).click();
  await expect(list.getByRole("textbox").first()).toHaveValue(ARABIC["Fresh bread"]);
  expect(await look(page, "languages", { widths: [390, 1440] })).toEqual([]);
  await dialog.getByRole("button", { name: "Add links for visitors" }).click();
  await expect(dialog.getByRole("status")).toContainText("Links added");
  await dialog.getByRole("button", { name: "Close" }).click();

  // The canvas shows each, and what is typed there goes into that language.
  const show = async (name: string) => {
    await page.getByRole("button", { name: /^Language:/ }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await show("Arabic");
  await expect(frame.locator("h1")).toHaveText(ARABIC["Fresh bread"]);
  await expect(frame.locator("body")).toHaveAttribute("dir", "rtl");
  await expect(frame.locator("html")).toHaveAttribute("lang", "ar");
  const heading = await frame.locator("h1").boundingBox();
  const text = await frame.locator("section h1 + *").boundingBox();
  const right = (b: typeof heading) => Math.round((b?.x ?? 0) + (b?.width ?? 0));
  expect(Math.abs(right(heading) - right(text))).toBeLessThan(3);
  expect(await look(page, "languages-arabic", { widths: [390, 1440] })).toEqual([]);

  await show("German");
  await expect(frame.locator("body")).not.toHaveAttribute("dir", "rtl");
  await frame.locator("h1").dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Warmes Brot");
  await page.keyboard.press("Escape");
  await expect(frame.locator("h1")).toHaveText("Warmes Brot");
  await show("English");
  await expect(frame.locator("h1")).toHaveText("Fresh bread");

  // The preview follows a visitor's link into another language.
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.locator('[role="dialog"] iframe').last().contentFrame();
  await preview.getByRole("link", { name: "العربية" }).click();
  await expect(
    page.locator('[role="dialog"] iframe').last().contentFrame().locator("h1"),
  ).toHaveText(ARABIC["Fresh bread"]);
  await page.keyboard.press("Escape");

  // The website has all three; pictures come in the languages that are chosen.
  const exported = async () => {
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await page.getByRole("button", { name: "Export file" }).click();
    const done = await download;
    return unzipSync(await readFile(await done.path()));
  };
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "Website" }).check();
  const site = await exported();
  const html = (name: string) => strFromU8(site[name] as Uint8Array);
  expect(html("index.html")).toContain("Fresh bread");
  expect(html("de.html")).toContain('<html lang="de">');
  expect(html("de.html")).toContain("Warmes Brot");
  expect(html("ar.html")).toContain('<html lang="ar" dir="rtl">');
  expect(html("ar.html")).toContain(ARABIC["Fresh bread"]);

  await page.getByRole("radio", { name: "PNG" }).check();
  await page.getByRole("checkbox", { name: "German" }).check();
  await page.getByRole("checkbox", { name: "Arabic" }).check();
  expect(await look(page, "languages-export", { widths: [390, 1440] })).toEqual([]);
  const pictures = Object.keys(await exported()).map((name) => name.split("/")[0]);
  expect(pictures.sort()).toEqual(["ar", "de", "en"]);
});
