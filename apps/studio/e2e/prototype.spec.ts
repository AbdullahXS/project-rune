import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";
import { look } from "./look.ts";

test("prototype: link a button to a frame, see the arrow and click through it", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("App");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

  // A second screen, and a button on the first.
  const first = await page.locator(".canvas-frame-box").first().getAttribute("data-frame");
  await page.getByRole("button", { name: "New frame" }).click();
  await page.getByRole("button", { name: "Zoom to fit" }).click();
  await page.getByRole("button", { name: `Frame ${first}` }).click();
  await page.keyboard.press("Escape");
  const home = page.frameLocator(`.canvas-frame-box[data-frame="${first}"] iframe`);
  await page.keyboard.press("b");
  await home.locator("section").click({ position: { x: 80, y: 200 } });
  await expect(canvas(page).locator("button")).toHaveCount(1);

  // Draw the link to the other frame by dragging its handle.
  await page.getByRole("button", { name: "Prototype links" }).click();
  await canvas(page).locator("button").click();
  const handle = (await page.getByTestId("connector-handle").boundingBox())!;
  const other = (await page.locator(".canvas-frame-box").nth(1).boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(other.x + other.width / 2, other.y + other.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("connector")).toHaveCount(1);

  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const window_ = page.getByRole("dialog", { name: "Preview" });
  await expect(window_).toContainText(first!);
  expect(await look(page, "editor-preview", { widths: [390, 1440] })).toEqual([]);
  await page.frameLocator('iframe[title="Preview screen"]').getByRole("link").click();
  await expect(window_).toContainText("Phone");
  await window_.getByRole("button", { name: "Previous screen" }).click();
  await expect(window_).toContainText(first!);
  await page.keyboard.press("Escape");
  await expect(window_).toHaveCount(0);
});
