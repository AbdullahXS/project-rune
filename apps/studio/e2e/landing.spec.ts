import { expect, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  sectionSignatures,
  switchViewport,
  waitSaved,
} from "./helpers.ts";

test("build a landing page by hand and it persists across reload", async ({ page }) => {
  await createProject(page, "Landing");
  for (const name of Object.values(PATTERNS)) await insertSection(page, name);

  const frame = canvas(page);
  await expect(frame.locator("body > *")).toHaveCount(6);

  // Hero heading text via the inspector.
  const h1 = frame.locator("h1").first();
  await h1.click();
  const textField = page.getByRole("textbox", { name: "Text", exact: true });
  await textField.fill("Ship pages that sing");
  await expect(h1).toHaveText("Ship pages that sing");

  // Inline edit of a paragraph (double click, type, Ctrl+Enter commits a multi-line block).
  const para = frame.locator("p").first();
  await para.dblclick();
  await expect(frame.locator("[data-rune-editing]")).toHaveCount(1);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Hand-written paragraph");
  await page.keyboard.press("Control+Enter");
  await expect(frame.locator("[data-rune-editing]")).toHaveCount(0);
  await expect(frame.getByText("Hand-written paragraph")).toHaveCount(1);

  // Inline edit of a heading, committed with Enter.
  const h2 = frame.locator("h2").first();
  await h2.dblclick();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Enter commits");
  await page.keyboard.press("Enter");
  await expect(h2).toHaveText("Enter commits");

  // Blur commits too.
  const p2 = frame.locator("p").nth(1);
  await p2.dblclick();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Blur commits");
  await page
    .getByRole("heading", { name: "Inspector" })
    .or(page.locator("aside[aria-label=Inspector]"))
    .click({ position: { x: 5, y: 5 } });
  await expect(frame.getByText("Blur commits")).toHaveCount(1);

  // Padding at Mobile.
  await frame
    .locator("section")
    .nth(1)
    .click({ position: { x: 3, y: 3 } });
  await switchViewport(page, "Mobile 390");
  await expect(page.getByTestId("style-target")).toContainText(/mobile/i);
  // Exact numbers belong to the advanced level.
  await page.getByRole("radio", { name: "Advanced" }).click();
  const padding = page.getByRole("textbox", { name: "Padding top", exact: true });
  await padding.fill("12px");
  await expect(padding).toHaveValue(/^12(px)?$/);
  await expect(frame.locator("section").nth(1)).toHaveCSS("padding-top", "12px");

  // No horizontal overflow at 390.
  const overflow = async () =>
    frame.locator("html").evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  const m = await overflow();
  expect(m.cw).toBe(390);
  expect(m.sw).toBeLessThanOrEqual(m.cw);
  await switchViewport(page, "Tablet 834");
  const t = await overflow();
  expect(t.sw).toBeLessThanOrEqual(t.cw);
  await switchViewport(page, "Desktop 1440");
  const d = await overflow();
  expect(d.sw).toBeLessThanOrEqual(d.cw);

  // Reload: everything persisted.
  await waitSaved(page);
  const before = await sectionSignatures(page);
  await page.reload();
  await expect(frame.locator("body > *")).toHaveCount(6);
  expect(await sectionSignatures(page)).toEqual(before);
  await expect(frame.locator("h1").first()).toHaveText("Ship pages that sing");
  await expect(frame.getByText("Hand-written paragraph")).toHaveCount(1);
  await expect(frame.getByText("Enter commits")).toHaveCount(1);
  await expect(frame.getByText("Blur commits")).toHaveCount(1);
  await switchViewport(page, "Mobile 390");
  await frame
    .locator("section")
    .nth(1)
    .click({ position: { x: 3, y: 3 } });
  await expect(frame.locator("section").nth(1)).toHaveCSS("padding-top", "12px");
  void advancedMode;
});
