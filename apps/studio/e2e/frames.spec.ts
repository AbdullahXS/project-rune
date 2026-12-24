import { expect, test } from "./fixtures.ts";
import { redo, undo } from "./helpers.ts";
import { look } from "./look.ts";

test("frames: many frames on one canvas, edited directly, moved, renamed and removed", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Screens");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

  const boxes = page.locator(".canvas-frame-box");
  const iframes = page.locator(".canvas-frame-box iframe");
  await expect(boxes).toHaveCount(1);
  const first = await boxes.first().getAttribute("data-frame");

  await page.getByRole("button", { name: "New frame" }).click();
  await expect(boxes).toHaveCount(2);
  await expect(iframes).toHaveCount(2);
  await page.getByRole("button", { name: "Zoom to fit" }).click();
  const a = boxes.nth(0);
  const b = boxes.nth(1);
  const inside = (i: number) => iframes.nth(i).contentFrame().locator(".rv");
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 10 });
    await page.mouse.up();
  };
  const point = async (i: number, fx: number, fy: number): Promise<[number, number]> => {
    const r = (await iframes.nth(i).boundingBox())!;
    return [r.x + r.width * fx, r.y + r.height * fy];
  };

  // Draw in the first frame while the second is active: no "switch page" step.
  await page.keyboard.press("r");
  await drag(await point(0, 0.2, 0.2), await point(0, 0.6, 0.35));
  await expect(inside(0)).toHaveCount(1);
  await expect(a).toHaveAttribute("data-active", "");

  // Drag it into the second frame, as one undo step.
  await drag(await point(0, 0.4, 0.28), await point(1, 0.5, 0.5));
  await expect(inside(1)).toHaveCount(1);
  await expect(inside(0)).toHaveCount(0);
  await expect(b).toHaveAttribute("data-active", "");
  await undo(page);
  await expect(inside(0)).toHaveCount(1);
  await expect(inside(1)).toHaveCount(0);
  await redo(page);
  await expect(inside(1)).toHaveCount(1);

  // Move a frame by its title.
  const title = a.getByRole("button", { name: `Frame ${first}` });
  const before = (await a.boundingBox())!;
  const t = (await title.boundingBox())!;
  await drag([t.x + 4, t.y + 4], [t.x + 4, t.y + 204]);
  await expect.poll(async () => (await a.boundingBox())!.y - before.y).toBeGreaterThan(150);
  await page.screenshot({ path: testInfo.outputPath("moved.png") });
  await undo(page);
  await expect.poll(async () => Math.abs((await a.boundingBox())!.y - before.y)).toBeLessThan(2);

  // Rename in place, resize, duplicate and delete.
  await a.getByRole("button", { name: `Frame ${first}` }).dblclick();
  await page.getByRole("textbox", { name: `Rename frame ${first}` }).fill("Home");
  await page.keyboard.press("Enter");
  await expect(a).toHaveAttribute("data-frame", "Home");

  await a.getByRole("button", { name: "Frame Home" }).click();
  const width = page.getByRole("textbox", { name: "Width" });
  const old = Number(await width.inputValue());
  const handle = (await page.getByTestId("frame-handle-e").boundingBox())!;
  await drag(
    [handle.x + handle.width / 2, handle.y + handle.height / 2],
    [handle.x + 60, handle.y + handle.height / 2],
  );
  await expect.poll(async () => Number(await width.inputValue())).toBeGreaterThan(old + 40);
  await undo(page);
  await expect(width).toHaveValue(String(old));

  await page.keyboard.press("Control+d");
  await expect(boxes).toHaveCount(3);
  await page.keyboard.press("Delete");
  await expect(boxes).toHaveCount(2);

  // The frame tool draws a new frame on empty workspace.
  await page.keyboard.press("Escape");
  await page.keyboard.press("f");
  const scroll = (await page.locator(".canvas-scroll").boundingBox())!;
  await drag(
    [scroll.x + 30, scroll.y + scroll.height - 190],
    [scroll.x + 130, scroll.y + scroll.height - 60],
  );
  await expect(boxes).toHaveCount(3);

  // Tidy up, and everything survives a reload.
  await page.getByRole("button", { name: "Tidy up frames" }).click();
  await page.getByRole("button", { name: "Zoom to fit" }).click();
  const phone = page.frameLocator('.canvas-frame-box[data-frame="Phone"] iframe').locator(".rv");
  await expect(phone).toHaveCount(1);
  await expect(phone).toBeVisible();
  // The element landed where it was dropped: around the middle of the other frame.
  const landed = await phone.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight];
  });
  for (const at of landed) expect(Math.abs(at - 0.5)).toBeLessThan(0.1);
  await page.screenshot({ path: testInfo.outputPath("frames.png") });
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(boxes).toHaveCount(3);
  await expect(page.locator('.canvas-frame-box[data-frame="Home"]')).toBeVisible();
});

test("frames: a website can show all its pages at once", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Site");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Add page" }).click();
  await page.getByRole("menuitem", { name: "Responsive page" }).click();

  const boxes = page.locator(".canvas-frame-box");
  await expect(boxes).toHaveCount(1);
  await page.getByRole("radio", { name: "All pages" }).click();
  await expect(boxes).toHaveCount(2);
  await page.getByRole("radio", { name: "Page", exact: true }).click();
  await expect(boxes).toHaveCount(1);
});

test("the frame tool offers social, print and ad sizes, and undo takes a new size back", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.locator(".canvas-frame-box")).toHaveCount(1);

  await page.keyboard.press("f");
  const more = page.getByRole("combobox", { name: "More sizes" });
  await more.selectOption("card");
  await page.getByRole("button", { name: "New frame" }).click();
  await expect(page.locator(".canvas-frame-box")).toHaveCount(2);
  const width = page.getByRole("textbox", { name: "Width" });
  const height = page.getByRole("textbox", { name: "Height" });
  await expect(width).toHaveValue("336");
  await expect(height).toHaveValue("192");
  await expect(more).toHaveValue("card");

  await more.selectOption("a4");
  await expect(width).toHaveValue("794");
  await expect(height).toHaveValue("1123");
  await undo(page);
  await expect(width).toHaveValue("336");
  expect(await look(page, "frame-sizes", { widths: [390, 1440] })).toEqual([]);
});

test("a frame keeps a layout grid of its own", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Grid");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const box = page.locator(".canvas-frame-box").first();
  const name = await box.getAttribute("data-frame");
  const select = () => page.getByRole("button", { name: `Frame ${name}` }).click();
  await select();
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("group", { name: "Layout grid" }).getByRole("button").click();
  const columns = page.getByTestId("layout-grid").locator("span");
  await expect(columns).toHaveCount(4);
  await inspector.getByRole("textbox", { name: "Columns" }).fill("6");
  await inspector.getByRole("textbox", { name: "Columns" }).press("Enter");
  await expect(columns).toHaveCount(6);
  await inspector.getByRole("textbox", { name: "Columns" }).fill("99");
  await inspector.getByRole("textbox", { name: "Columns" }).press("Enter");
  await expect(inspector.getByRole("alert")).toContainText("out of range");
  await expect(columns).toHaveCount(6);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await select();
  await page.keyboard.press("Shift+G");
  await expect(columns).toHaveCount(6);
  await inspector.getByRole("button", { name: "Reset layout grid" }).click();
  await expect(columns).toHaveCount(4);
});
