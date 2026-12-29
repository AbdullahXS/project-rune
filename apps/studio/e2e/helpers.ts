import { expect, type FrameLocator, type Page } from "@playwright/test";

export const canvas = (page: Page): FrameLocator =>
  page.frameLocator('iframe[title="Page preview"]');

/** Home -> New project dialog -> editor. */
export async function createProject(page: Page, name = "Landing test") {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
  await expect(page.locator('iframe[title="Page preview"]')).toBeVisible();
}

/** Insert a library pattern by its menu name (see @rune/patterns). */
export async function insertSection(page: Page, name: string) {
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("dialog", { name: "Insert" })).toBeHidden();
}

/** Light to dark, or back: in the menu under the name of the app. */
export async function switchTheme(page: Page) {
  await page.getByRole("menuitem", { name: "Rune", exact: true }).click();
  await page.getByRole("menuitem", { name: /^(Light|Dark) theme/ }).click();
}

export const PATTERNS = {
  nav: "Header with navigation",
  hero: "Hero, centered",
  features: "Features, three-up",
  pricing: "Pricing, three tiers",
  faq: "FAQ",
  footer: "Footer with link columns",
} as const;

/** Top-level section elements of the page, in order, as seen on the canvas. */
export async function topLevelOrder(page: Page): Promise<string[]> {
  return canvas(page)
    .locator("body")
    .evaluate((body) =>
      Array.from(body.children).map((el) => el.getAttribute("data-rune-id") ?? ""),
    );
}

/** Text content (first heading) of each top-level section. */
export async function sectionSignatures(page: Page): Promise<string[]> {
  return canvas(page)
    .locator("body")
    .evaluate((body) =>
      Array.from(body.children).map((el) =>
        (el.querySelector("h1,h2,h3,a,p")?.textContent ?? "").trim(),
      ),
    );
}

export async function undo(page: Page) {
  await page.getByRole("button", { name: "Undo" }).click();
}
export async function redo(page: Page) {
  await page.getByRole("button", { name: "Redo" }).click();
}

/**
 * What was copied, read by pasting it on a page beside the app: asking for the clipboard itself
 * needs a permission that only Chromium can give to a test. In WebKit this is the clipboard of the
 * computer, so leave such a test out where a person works (see canvas-tools.spec.ts).
 */
export async function clipboard(page: Page): Promise<{ text: string; kinds: string[] }> {
  const beside = await page.context().newPage();
  try {
    await beside.setContent("<textarea></textarea>");
    await beside.locator("textarea").focus();
    await beside.evaluate(() => {
      const kept = window as unknown as { pasted?: { text: string; kinds: string[] } };
      document.addEventListener("paste", (e) => {
        const items = [...(e.clipboardData?.items ?? [])];
        kept.pasted = {
          text: e.clipboardData?.getData("text/plain") ?? "",
          kinds: items.map((item) => item.type),
        };
      });
    });
    await beside.keyboard.press("ControlOrMeta+v");
    return await beside.evaluate(
      () =>
        (window as unknown as { pasted?: { text: string; kinds: string[] } }).pasted ?? {
          text: "",
          kinds: [],
        },
    );
  } finally {
    await beside.close();
    await page.bringToFront();
  }
}

/** Wait until the autosave indicator settles. */
export async function waitSaved(page: Page) {
  await expect(page.locator('.save-state[data-state="saved"]')).toBeVisible();
}

export const switchViewport = (page: Page, v: "Desktop 1440" | "Tablet 834" | "Mobile 390") =>
  page.getByRole("radio", { name: v }).click();

/** Set the ?-less app into Advanced mode so the layer tree is always visible. */
export async function advancedMode(page: Page) {
  await page.getByRole("radio", { name: "Advanced" }).click();
}
