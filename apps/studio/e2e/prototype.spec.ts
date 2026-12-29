import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";
import { look } from "./look.ts";
import { openPrototype, walkThrough } from "./prototype-app.ts";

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

test("prototype: screens move, scroll under what stays, answer to hovering and lead on alone", async ({
  page,
}) => {
  await page.goto("/");
  await openPrototype(page);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const trips = page.locator('.canvas-frame-box[data-frame="Trips"] iframe').contentFrame();
  const canvasButton = (name: string) => trips.getByRole("button", { name, exact: true });
  const add = async (item: string) => {
    const section = inspector.getByRole("button", { name: "Interactions", exact: true });
    if ((await section.getAttribute("aria-expanded")) === "false") await section.click();
    await inspector.getByRole("button", { name: "Add interaction" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };

  // On click to the other screen, which pushes this one away.
  await canvasButton("Lisbon").click();
  await add("On click");
  // Screens are chosen by their name, with their picture beside it.
  const destination = inspector.getByRole("button", { name: /Destination$/ });
  await destination.click();
  const screens = page.getByRole("listbox", { name: "Destination" });
  await expect(screens.getByRole("option", { name: "Lisbon" }).locator("iframe")).toBeVisible();
  expect(await look(page, "prototype-screens", { widths: [1440] })).toEqual([]);
  await screens.getByRole("option", { name: "Lisbon" }).click();
  await expect(destination).toContainText("Lisbon");
  await inspector.getByLabel("Transition").selectOption("push");
  await expect(inspector.getByLabel("Duration in milliseconds")).toHaveValue("300");
  await inspector.getByLabel("Duration in milliseconds").fill("600");
  await page.keyboard.press("Enter");
  // Nothing is squeezed: an address and the words of a list can be read.
  const wide = async (label: string) =>
    (await inspector.getByLabel(label, { exact: true }).first().boundingBox())?.width;
  expect((await destination.boundingBox())?.width).toBeGreaterThan(180);
  for (const label of ["Transition", "Side", "Easing"]) {
    expect(await wide(label)).toBeGreaterThan(110);
  }
  expect(await look(page, "prototype-fields", { widths: [1440] })).toEqual([]);

  // The bar stays where it is.
  await canvasButton("Search").click();
  await add("Stay while scrolling");
  await expect(inspector.getByLabel("Stays while scrolling")).toBeChecked();

  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const window_ = page.getByRole("dialog", { name: "Preview" });
  const screen = page.frameLocator('iframe[title="Preview screen"]');
  await window_.getByLabel("Device").selectOption({ label: "Phone" });
  const frame = page.locator('iframe[title="Preview screen"]');
  await expect(frame).toHaveAttribute("height", "844");
  const bar = screen.getByRole("button", { name: "Search" });
  const before = await bar.boundingBox();
  await screen.getByRole("button", { name: "Lisbon" }).hover();
  await page.mouse.wheel(0, 300);
  const scrolled = () => frame.evaluate((f: HTMLIFrameElement) => f.contentWindow?.scrollY ?? 0);
  await expect.poll(scrolled).toBeGreaterThan(100);
  expect((await bar.boundingBox())?.y).toBeCloseTo(before?.y ?? -1, 0);
  expect(await look(page, "prototype-device", { widths: [390, 1440] })).toEqual([]);
  await frame.evaluate((f: HTMLIFrameElement) => f.contentWindow?.scrollTo(0, 0));

  // A sheet comes up when the pointer is over the button.
  const place = (await screen.getByRole("button", { name: "Filter" }).boundingBox())!;
  await page.mouse.move(place.x - 10, place.y - 10);
  await page.mouse.move(place.x + 20, place.y + 20, { steps: 4 });
  await expect(screen.getByRole("dialog", { name: "Filter" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(screen.getByRole("dialog", { name: "Filter" })).toBeHidden();

  // Both screens are in sight while one pushes the other, and the second leads back by itself.
  await screen.getByRole("button", { name: "Lisbon" }).click();
  await expect(page.locator('iframe[title="Last screen"]')).toBeAttached();
  await page.screenshot({ path: "../../.tmp/prototype-push.png" });
  await expect(window_).toContainText("Lisbon");
  await expect(page.locator('iframe[title="Last screen"]')).toHaveCount(0);
  await expect(window_).toContainText("Trips", { timeout: 5000 });
  await expect(page.locator('iframe[title="Last screen"]')).toHaveCount(0);

  // Back in the middle of the way: nothing of either transition is left over.
  await screen.getByRole("button", { name: "Lisbon" }).click();
  await expect(page.locator('iframe[title="Last screen"]')).toBeAttached();
  await window_.getByRole("button", { name: "Previous screen" }).click();
  await expect(window_).toContainText("Trips");
  await expect(page.locator('iframe[title="Last screen"]')).toHaveCount(0);
  await expect(screen.getByRole("button", { name: "Lisbon" })).toBeVisible();

  // Without movement for whoever asked for that.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await screen.getByRole("button", { name: "Lisbon" }).click();
  await expect(window_).toContainText("Lisbon");
  await expect(page.locator('iframe[title="Last screen"]')).toHaveCount(0);
  // The same screen for the third time, now without a movement: the one before it goes too.
  await window_.getByRole("button", { name: "Previous screen" }).click();
  await expect(window_).toContainText("Trips");
  await expect(page.locator('iframe[title="Last screen"]')).toHaveCount(0);
  await window_.getByRole("button", { name: "Close preview" }).click();
});

test("prototype: begins with its starting screen, and this one on request", async ({ page }) => {
  await page.goto("/");
  await openPrototype(page);
  // The second frame's own settings.
  await page.getByRole("button", { name: "Frame Lisbon", exact: true }).click();
  await page.keyboard.press("Escape");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByLabel("Starting screen").check();
  await page.getByRole("button", { name: "Frame Trips", exact: true }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const window_ = page.getByRole("dialog", { name: "Preview" });
  await expect(window_.locator(".present-name")).toHaveText("Lisbon");
  await page.keyboard.press("Escape");
  await page.getByRole("menuitem", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Preview this screen" }).click();
  await expect(window_.locator(".present-name")).toHaveText("Trips");
  await window_.getByRole("button", { name: "Restart" }).click();
  await expect(window_.locator(".present-name")).toHaveText("Lisbon");
});

test("prototype: the whole of it in the preview, by mouse and keyboard", async ({ page }) => {
  await page.goto("/");
  await openPrototype(page, true);
  // How long the running transition is, read when a second screen comes into the window.
  await page.evaluate(() => {
    const w = window as { moves?: number[] };
    w.moves = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keys, timing) {
      if (this.classList.contains("present-page") && !this.hasAttribute("data-leaves")) {
        w.moves?.push(Number((timing as KeyframeAnimationOptions).duration));
      }
      return animate.call(this, keys, timing);
    };
  });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const frame = page.locator('iframe[title="Preview screen"]');
  await expect(frame).toHaveAttribute("height", "844");
  await walkThrough({
    page,
    screen: page.frameLocator('iframe[title="Preview screen"]'),
    scrolled: () => frame.evaluate((f: HTMLIFrameElement) => f.contentWindow?.scrollY ?? 0),
    moved: async () => {
      await expect(page.locator('iframe[title="Last screen"]')).toHaveCount(0);
      return page.evaluate(() => (window as { moves?: number[] }).moves?.shift() ?? 0);
    },
    shot: (name) => page.screenshot({ path: `../../.tmp/look/walk-app-${name}.png` }),
  });
});
