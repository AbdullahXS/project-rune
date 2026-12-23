import { mkdirSync } from "node:fs";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

const SHOTS = "../../.tmp/where-used";
mkdirSync(SHOTS, { recursive: true });

const png = async (page: import("@playwright/test").Page, colour: string) =>
  Buffer.from(
    await page.evaluate((fill) => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d")!;
      g.fillStyle = fill;
      g.fillRect(0, 0, 240, 160);
      return c.toDataURL("image/png").split(",")[1]!;
    }, colour),
    "base64",
  );

test("a picture is found in every place and replaced only where wanted", async ({ page }) => {
  await createProject(page, "Uses");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles([
    { name: "old.png", mimeType: "image/png", buffer: await png(page, "#d33") },
    { name: "new.png", mimeType: "image/png", buffer: await png(page, "#3a3") },
  ]);
  const insert = page.getByRole("button", { name: /^Insert old/ });
  await insert.click();
  const images = canvas(page).locator("img");
  await expect(images).toHaveCount(1);
  await insert.click();
  await expect(images).toHaveCount(2);
  const src = () => images.evaluateAll((all) => all.map((i) => (i as HTMLImageElement).src));
  const [before] = await src();

  await page.getByRole("button", { name: /^Asset actions for old/ }).click();
  await page.getByRole("menuitem", { name: "Where used, replace" }).click();
  const dialog = page.getByRole("dialog");
  const places = dialog.getByRole("list", { name: "Where used" }).getByRole("listitem");
  await expect(places).toHaveCount(2);
  const replace = dialog.getByRole("button", { name: "Replace in 2 places" });
  await expect(replace).toBeDisabled();

  await dialog.getByRole("button", { name: /^new/ }).click();
  await places.first().getByRole("checkbox").click({ force: true });
  await expect(dialog.getByRole("button", { name: "Replace in 1 place" })).toBeEnabled();
  // The preview is the page itself: one place still shows the old picture, the other the new one.
  const shown = (at: number) =>
    places
      .nth(at)
      .frameLocator("iframe")
      .locator("img")
      .evaluateAll((all) => new Set(all.map((i) => (i as HTMLImageElement).src)).size);
  await expect.poll(() => shown(1)).toBe(2);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/dialog.png` });
  await dialog.getByRole("button", { name: "Replace in 1 place" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await src()).filter((s) => s === before).length).toBe(1);

  await undo(page);
  await expect.poll(async () => (await src()).filter((s) => s === before).length).toBe(2);

  await page.getByRole("button", { name: /^Asset actions for old/ }).click();
  await page.getByRole("menuitem", { name: "Where used, replace" }).click();
  await places.last().getByRole("button", { name: /^Show/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Alt text" })).toBeVisible();
});
