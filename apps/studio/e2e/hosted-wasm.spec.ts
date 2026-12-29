/**
 * What WebAssembly is allowed for (ADR-0026), under exactly the policy of infrastructure/Caddyfile:
 * two bodies joined, a body that falls, and a model whose shapes are packed with meshopt.
 * `files/crate-meshopt.glb` is a box of 12 triangles, written with meshoptimizer 1.1.1 (MIT).
 * AI on this PC has its part in hosted.spec.ts.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const shape = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "3D shape", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};

// Without a graphics card every 3D picture is drawn by the processor.
test.describe.configure({ timeout: 240_000 });

test.beforeEach(async ({ page }) => {
  await createProject(page, "Compiled");
  await page.getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
});

test("the policy allows WebAssembly, and still no code from text", async ({ page }) => {
  const [response] = await Promise.all([page.waitForEvent("response"), page.reload()]);
  const policy = (await response.allHeaders())["content-security-policy"] ?? "";
  expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval';");
  expect(policy).not.toContain("'unsafe-eval'");
  const refused = await page.evaluate(() => {
    try {
      return new Function("return false")() as boolean;
    } catch {
      return true;
    }
  });
  expect(refused).toBe(true);
});

test("two bodies are joined, and stay joined when that is applied", async ({ page }) => {
  await shape(page, "Box");
  await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
  await shape(page, "Sphere");
  await inspector(page).getByRole("button", { name: "Add modifier" }).click();
  await page.getByRole("menuitem", { name: "Boolean", exact: true }).click();
  await expect(inspector(page).getByRole("combobox", { name: "Boolean object" })).not.toHaveValue(
    "",
  );
  await page.waitForTimeout(3000);
  await expect(inspector(page).getByText("not available here")).toHaveCount(0);
  await inspector(page).getByRole("button", { name: "Apply modifiers" }).click();
  await expect(inspector(page).getByRole("button", { name: "Edit mesh" })).toBeVisible();
});

test("a body falls", async ({ page }) => {
  await shape(page, "Box");
  await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
  await inspector(page).getByRole("button", { name: "Physics", exact: true }).click();
  await inspector(page).getByRole("combobox", { name: "Body", exact: true }).selectOption("Falls");
  const y = inspector(page).getByRole("textbox", { name: "Box Position Y", exact: true });
  await y.fill("300");
  await page.keyboard.press("Enter");
  await inspector(page).getByRole("button", { name: "Simulate from playhead" }).click();
  await expect(
    inspector(page).getByRole("button", { name: "Animate Box Position", pressed: true }),
  ).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("End");
  await expect
    .poll(async () => Number(await y.inputValue()), { timeout: 30_000 })
    .toBeLessThan(290);
});

test("a compressed model opens", async ({ page }) => {
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "3D model…" }).click();
  const dialog = page.getByRole("dialog", { name: "3D model" });
  await dialog
    .getByLabel("3D model file")
    .setInputFiles(
      new URL("files/crate-meshopt.glb", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"),
    );
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
});
