/**
 * What only the real content policy decides. Runs with RUNE_E2E_ENGINE=chromium: the production build
 * under exactly the policy of infrastructure/Caddyfile.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

const mayCompile = (page: Page) =>
  page.evaluate(() => {
    try {
      return Boolean(new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])));
    } catch {
      return false;
    }
  });

test("AI on this PC is offered only where it can run; cutting out by hand always is", async ({
  page,
}) => {
  await createProject(page, "Policy");
  const able = await mayCompile(page);
  await page.getByRole("tab", { name: "Assets" }).click();
  await expect(page.getByRole("button", { name: "Upload images" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Subtitles from speech" })).toHaveCount(
    able ? 1 : 0,
  );

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 300;
    c.height = 200;
    c.getContext("2d")!.fillRect(0, 0, 300, 200);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await (await chooser).setFiles({
    name: "black.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page
    .getByRole("button", { name: /^Insert / })
    .first()
    .click();
  await canvas(page).locator("img").click();

  const panel = page.getByRole("region", { name: able ? "AI on this PC" : "Cut-out", exact: true });
  await expect(panel).toBeVisible();
  for (const name of ["Remove background", "Enlarge…", "Models…"]) {
    await expect(panel.getByRole("button", { name })).toHaveCount(able ? 1 : 0);
  }
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../../.tmp/hosted-panel.png" });

  await panel.getByRole("button", { name: "Cut out…" }).click();
  const dialog = page.getByRole("dialog", { name: "Cut out" });
  await expect(dialog.getByRole("button", { name: "Find subject" })).toHaveCount(able ? 1 : 0);
  await expect(dialog.getByText("Click", { exact: true })).toHaveCount(able ? 1 : 0);
  await dialog.getByText("Erase", { exact: true }).click();
  const box = (await dialog.getByRole("application").boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 4, box.y + 8, { steps: 8 });
  await page.mouse.up();
  await page.screenshot({ path: "../../.tmp/hosted-cutout.png" });
  await dialog.getByRole("button", { name: "Cut out", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(panel.getByRole("button", { name: "Edit cut-out…" })).toBeVisible();
});
