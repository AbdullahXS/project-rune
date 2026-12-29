/** Design tokens from a file: shown first, taken in as one step, and undone as one. */
import { mkdirSync } from "node:fs";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

const OUT = "test-results/tokens";
mkdirSync(OUT, { recursive: true });

const file = (name: string, content: unknown) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)),
});
const colour = ($value: string) => ({ $type: "color", $value });

for (const scheme of ["dark", "light"] as const) {
  test(`tokens and modes from files, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await createProject(page, "Tokens");
    await insertSection(page, PATTERNS.hero);
    const ground = () =>
      canvas(page)
        .locator("body")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    const before = await ground();
    await page.getByRole("button", { name: "Design system" }).click();
    const drawer = page.getByRole("complementary", { name: "Design system" });
    const choose = async (...files: ReturnType<typeof file>[]) => {
      const chooser = page.waitForEvent("filechooser");
      await drawer.getByRole("button", { name: "Import design tokens" }).click();
      await (await chooser).setFiles(files);
    };

    // A file that is none says so and changes nothing.
    await choose(file("notes.json", "{"));
    await expect(drawer.getByText(/not JSON/)).toBeVisible();

    const resolver = {
      version: "2025.10",
      sets: { core: { sources: [{ $ref: "core.json" }] } },
      modifiers: {
        theme: {
          contexts: { day: [], night: [{ color: { bg: colour("#0b1f2a") } }] },
          default: "day",
        },
      },
      resolutionOrder: [{ $ref: "#/sets/core" }, { $ref: "#/modifiers/theme" }],
    };
    const core = {
      color: { bg: colour("#dff5ee"), harbour: colour("#e4572e") },
      angle: { $type: "gradient", $value: [] },
    };
    await choose(file("brand.resolver.json", resolver), file("core.json", core));
    const dialog = page.getByRole("dialog", { name: "Import design tokens" });
    await expect(dialog.getByRole("row", { name: /color\.bg #/ })).toContainText("#dff5ee");
    await expect(dialog.getByRole("row", { name: /color\.harbour/ })).toContainText("New");
    await expect(dialog.getByRole("row", { name: /in night/ })).toContainText("#0b1f2a");
    await expect(dialog.getByText("1 entry left out")).toBeVisible();
    await page.screenshot({ path: `${OUT}/import-${scheme}.png` });
    await page.setViewportSize({ width: 390, height: 780 });
    await expect(dialog.getByRole("button", { name: "Import", exact: true })).toBeInViewport();
    const spill = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(spill).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${OUT}/import-${scheme}-390.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await ground()).toBe(before);

    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(ground).toBe("rgb(223, 245, 238)");
    await drawer.getByRole("tab", { name: "Modes" }).click();
    await expect(drawer.getByRole("region", { name: "theme" })).toBeVisible();
    await page.screenshot({ path: `${OUT}/modes-${scheme}.png` });

    // The same files again have nothing to change.
    await choose(file("brand.resolver.json", resolver), file("core.json", core));
    await expect(dialog.getByText("Already matches. Nothing would change.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await undo(page);
    await expect.poll(ground).toBe(before);
    await expect(drawer.getByRole("region", { name: "theme" })).toHaveCount(0);
  });
}
