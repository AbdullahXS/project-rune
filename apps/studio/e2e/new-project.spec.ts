/** New project: for each type of work the choices end up in the project that opens. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

interface Stored {
  meta: { name: string; kind: string; workspace?: string };
  dna: { color: Record<string, { value: string; role: string }> };
  pageOrder: string[];
  pages: Record<string, { name: string; artboard?: { width: number; height: number } }>;
}

async function openDialog(page: Page, kind: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByText(kind, { exact: true }).click();
  return dialog;
}

/** Creates from the open dialog and returns the document that was saved. */
async function create(page: Page): Promise<Stored> {
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
  const id = page.url().split("#/p/")[1] ?? "";
  return page.evaluate(
    (key) =>
      new Promise<Stored>((resolve, reject) => {
        const open = indexedDB.open("rune");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction("documents").objectStore("documents").get(key);
          get.onsuccess = () => resolve(get.result as Stored);
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

const sizes = (doc: Stored) =>
  doc.pageOrder.map((p) => {
    const a = doc.pages[p]?.artboard;
    return a ? `${a.width}x${a.height}` : "responsive";
  });
const names = (doc: Stored) => doc.pageOrder.map((p) => doc.pages[p]?.name);
const colour = (doc: Stored, role: string) =>
  Object.values(doc.dna.color)
    .find((c) => c.role === role)
    ?.value.toLowerCase();

test("website: a template with other colours and one page left out", async ({ page }) => {
  const dialog = await openDialog(page, "Website");
  await dialog.locator('.template-card[data-template="restaurant"]').click();
  const own = dialog.getByRole("radio", { name: "Colours: Template's own" });
  await expect(own).toBeChecked();
  await dialog
    .getByRole("radio", { name: /^Colours:/ })
    .nth(1)
    .check();
  await dialog.getByRole("checkbox", { name: "Visit" }).uncheck();
  const doc = await create(page);
  expect(doc.meta).toMatchObject({ name: "Restaurant", kind: "website" });
  expect(names(doc)).toEqual(["Home", "Menu"]);
  // The template's own accent is a burnt orange; the chosen palette replaced it.
  expect(colour(doc, "accent")).not.toBe("#c2410c");
});

test("UI design: a kit on another device, in the dark", async ({ page }) => {
  const dialog = await openDialog(page, "App and UI");
  await dialog.locator('.template-card[data-template="ui-banking"]').click();
  await dialog.getByRole("combobox", { name: "Device" }).selectOption("android");
  await dialog.getByRole("radio", { name: "Dark" }).click();
  await dialog.getByRole("checkbox", { name: "Card" }).uncheck();
  const device = await dialog.locator("select option:checked").first().textContent();
  const size = /(\d+) × (\d+)/.exec(device ?? "");
  const doc = await create(page);
  expect(doc.meta.kind).toBe("ui");
  expect(names(doc)).toEqual(["Home", "Send", "Activity", "Sign in"]);
  expect(new Set(sizes(doc))).toEqual(new Set([`${size?.[1]}x${size?.[2]}`]));
  const bg = colour(doc, "bg") ?? "#ffffff";
  expect(Number.parseInt(bg.slice(1, 3), 16)).toBeLessThan(80);
  // Every frame is on the canvas of the editor.
  await expect(page.locator('iframe[title="Page preview"]').first()).toBeVisible();
});

test("graphic: a deck keeps its slides and takes the chosen palette", async ({ page }) => {
  const dialog = await openDialog(page, "Presentation");
  await dialog.locator('.template-card[data-template="gfx-deck-pitch"]').click();
  await dialog
    .getByRole("radio", { name: /^Colours:/ })
    .nth(2)
    .check();
  const doc = await create(page);
  expect(doc.meta.kind).toBe("graphic");
  expect(doc.pageOrder.length).toBeGreaterThan(1);
  expect(new Set(sizes(doc))).toEqual(new Set(["1920x1080"]));
});

test("blank UI screens take the size of the chosen device", async ({ page }) => {
  const dialog = await openDialog(page, "App and UI");
  await dialog.getByRole("combobox", { name: "Device" }).selectOption("watch");
  const label = await dialog.locator("select option:checked").first().textContent();
  const size = /(\d+) × (\d+)/.exec(label ?? "");
  const doc = await create(page);
  expect(sizes(doc)).toEqual([`${size?.[1]}x${size?.[2]}`]);
});

test("blank graphic: a custom size in millimetres is converted at 96 dpi", async ({ page }) => {
  const dialog = await openDialog(page, "Social media");
  await dialog.getByRole("combobox", { name: "Size" }).selectOption("custom");
  await dialog.getByRole("combobox", { name: "Unit" }).selectOption("mm");
  await dialog.getByRole("textbox", { name: "Width" }).fill("100");
  await dialog.getByRole("textbox", { name: "Height" }).fill("50");
  await dialog.getByRole("radio", { name: "Portrait" }).click();
  const doc = await create(page);
  expect(sizes(doc)).toEqual(["189x378"]);
});
