import { expect, test } from "./fixtures.ts";
import { redo, undo } from "./helpers.ts";

test("sizes: a set follows its master, holds a rule and exports every size", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Campaign");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

  const boxes = page.locator(".canvas-frame-box");
  await expect(boxes).toHaveCount(1);
  const inspector = page.getByRole("complementary", { name: "Inspector" });

  await inspector.getByRole("combobox", { name: "Add size" }).selectOption({ index: 2 });
  await expect(boxes).toHaveCount(2);
  await undo(page);
  await expect(boxes).toHaveCount(1);
  await redo(page);
  await expect(boxes).toHaveCount(2);

  // Text drawn on the master appears in the other size.
  const frames = page.locator(".canvas-frame-box iframe");
  const master = (await frames.first().boundingBox())!;
  await page.keyboard.press("t");
  await page.mouse.move(master.x + master.width * 0.2, master.y + master.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(master.x + master.width * 0.8, master.y + master.height * 0.3, {
    steps: 5,
  });
  await page.mouse.up();
  await page.keyboard.type("Sale");
  await page.keyboard.press("Escape");
  await expect(frames.nth(1).contentFrame().locator("body")).toContainText("Sale");

  // A rule that the change would break refuses it and says why.
  const rules = inspector.getByRole("region", { name: "Rules" });
  await rules.getByRole("button", { name: "Rules" }).click();
  await rules.getByRole("textbox", { name: "Most lines" }).fill("1");
  await page.screenshot({ path: testInfo.outputPath("rules.png") });
  await frames.first().contentFrame().getByText("Sale").dblclick({ force: true });
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("more");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alert")).toContainText("at most 1");
  await page.screenshot({ path: testInfo.outputPath("refused.png") });
  await page.getByRole("alert").getByRole("button", { name: "Close" }).click();

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Zoom to fit" }).click();
  await boxes
    .first()
    .getByRole("button", { name: /^Frame / })
    .click();

  const sizes = inspector.getByRole("group", { name: "Sizes" });
  await expect(sizes.getByText(/^Master/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("sizes.png") });

  await sizes.getByRole("button", { name: "Export all sizes" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("export.png") });
  await dialog.getByRole("button", { name: "Export file" }).click();
  await expect(dialog).toContainText("is ready (2 files", { timeout: 90_000 });
});
