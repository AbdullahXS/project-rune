import { expect, type Page, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

const SHOTS = "../../.tmp/help";

const help = (page: Page) => page.getByRole("dialog", { name: "Help" });

async function openFromHome(page: Page) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Help" }).click();
  await expect(help(page)).toBeVisible();
}

test("opens from home, and search shows the matching section", async ({ page }) => {
  await page.goto("/");
  await openFromHome(page);
  const dialog = help(page);
  await expect(dialog.getByRole("heading", { name: "Install on Windows" })).toBeVisible();

  await dialog.getByRole("searchbox", { name: "Search help" }).fill("glossary");
  await expect(dialog.getByRole("heading", { name: "Glossary", exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Install on Windows" })).toHaveCount(0);

  await dialog.getByRole("searchbox", { name: "Search help" }).fill("zzzz");
  await expect(dialog.getByText("No matches")).toBeVisible();

  await dialog.getByRole("button", { name: "Close help" }).click();
  await expect(dialog).toBeHidden();
});

test("opens from the editor's command menu, by keyboard", async ({ page }) => {
  await createProject(page, "Help test");
  await page.keyboard.press("Control+k");
  await page.getByRole("searchbox", { name: "Search commands" }).fill("help");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const dialog = help(page);
  await expect(dialog).toBeVisible();

  const contents = dialog.getByRole("navigation", { name: "Contents" });
  await contents.getByRole("button", { name: "Troubleshooting" }).press("Enter");
  await expect(dialog.getByRole("heading", { name: "Troubleshooting" })).toBeInViewport();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

for (const width of [1440, 1024]) {
  for (const scheme of ["dark", "light"] as const) {
    test(`looks right at ${width} px, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await openFromHome(page);
      await expect(help(page).getByRole("heading", { name: "Install on Windows" })).toBeVisible();
      const sideways = await help(page)
        .getByRole("article", { name: "Guide" })
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(sideways).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/help-${width}-${scheme}.png` });
    });
  }
}
