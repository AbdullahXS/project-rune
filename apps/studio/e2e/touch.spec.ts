/** Rune with fingers. Runs in the projects "phone" and "tablet" only (playwright.config.ts). */
import type { Page } from "@playwright/test";
import { type At, drag, on, pen, pinch, press, tap, tapTwice, touch } from "./fingers.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

const percent = async (page: Page) =>
  Number.parseInt((await page.getByTestId("zoom-level").textContent()) ?? "", 10);
const bar = (page: Page) => page.getByRole("toolbar", { name: "Touch" });
const undoButton = (page: Page) => bar(page).getByRole("button", { name: "Undo", exact: true });
const press1 = async (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().tap();
/** A phone shows its panels one at a time, from below. */
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 640;
/** Under 900 px the panels are closed at first, on a tablet held upright too. */
const sidebar = async (page: Page) => {
  if (!(await page.locator(".panel-left").isVisible())) await press1(page, "Sidebar");
};
const box = (page: Page) => page.locator(".sel-frame");
/** The page itself is never zoomed or scrolled by the browser. */
const steady = (page: Page) =>
  page.evaluate(() => {
    const v = window.visualViewport;
    return [v?.scale, v?.offsetLeft, v?.offsetTop, window.scrollX, window.scrollY];
  });

test("a page: tap, drag, pinch, hold and taps of two and three fingers", async ({ page }) => {
  await createProject(page, "Fingers");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const heading = frame.locator("h1");

  // Two fingers zoom around the place between them, and the browser stays out of it.
  const before = await percent(page);
  const at = await on(heading);
  const grown = (await heading.boundingBox())!.width;
  await pinch(page, at, 2.5);
  await expect.poll(() => percent(page)).toBeGreaterThan(before * 2);
  // The number changes with the first steps of the fingers; the view follows to the last one.
  await expect.poll(async () => (await heading.boundingBox())!.width / grown).toBeGreaterThan(2);
  await expect.poll(async () => Math.abs((await on(heading)).x - at.x)).toBeLessThan(12);
  // On a tall screen the whole page still fits from top to bottom, so there is nothing to scroll and
  // the heading moves down. Larger, it stays exactly between the fingers in both directions.
  const near = await on(heading);
  const large = (await heading.boundingBox())!.width;
  await pinch(page, near, 2);
  await expect.poll(async () => (await heading.boundingBox())!.width / large).toBeGreaterThan(1.6);
  await expect
    .poll(async () => {
      const after = await on(heading);
      return Math.hypot(after.x - near.x, after.y - near.y);
    })
    .toBeLessThan(12);
  expect(await steady(page)).toEqual([1, 0, 0, 0, 0]);
  // Nothing was chosen or changed by that.
  const undos = undoButton(page);

  // A tap chooses and never moves, even when the finger wobbles.
  const words = await heading.textContent();
  const p = await on(heading);
  await touch(page, "touchStart", [p]);
  await touch(page, "touchMove", [{ x: p.x + 5, y: p.y + 4 }]);
  await touch(page, "touchEnd", []);
  await expect(box(page)).toBeVisible();
  await expect(heading).toHaveText(words ?? "");
  expect((await on(heading)).x).toBeCloseTo(p.x, 0);

  // A held finger opens the menu of the right button.
  await press(page, await on(heading));
  await expect(page.getByRole("menuitem", { name: /^Duplicate/ })).toBeVisible();
  await tap(page, await on(page.getByRole("menuitem", { name: /^Duplicate/ })));
  await expect(heading).toHaveCount(2);
  await expect(undos).toBeEnabled();

  // Two fingers take a step back, three bring it again.
  const middle = await on(page.getByRole("region", { name: "Canvas" }), 0.5, 0.75);
  const beside = { x: middle.x + 70, y: middle.y };
  await tap(page, middle, beside);
  await expect(heading).toHaveCount(1);
  await tap(page, middle, beside, { x: middle.x - 70, y: middle.y + 10 });
  await expect(heading).toHaveCount(2);
  await tap(page, middle, beside);
  await expect(heading).toHaveCount(1);
});

test("drawing and moving: one step each, none for a call that comes in", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().tap();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).tap();
  const board = canvas(page).locator("section");
  await expect(board).toHaveCSS("width", "1080px");
  await page.waitForTimeout(400);
  const shapes = canvas(page).locator(".rv");
  const at = (u: number, v: number) => on(board, u, v);
  const left = () => shapes.first().evaluate((el) => Number.parseFloat(getComputedStyle(el).left));

  const draw = async (a: At, b: At) => {
    await page.getByRole("radio", { name: "Rectangle", exact: true }).tap();
    await drag(page, a, b);
  };
  await draw(await at(0.1, 0.1), await at(0.45, 0.35));
  await expect(shapes).toHaveCount(1);
  await expect(undoButton(page)).toBeEnabled();
  const start = await left();

  await drag(page, await at(0.27, 0.22), await at(0.42, 0.5));
  await expect.poll(left).toBeGreaterThan(start + 60);
  await undoButton(page).tap();
  await expect.poll(left).toBe(start);

  // The drag of a finger that is taken away by the system leaves nothing behind.
  await drag(page, await at(0.27, 0.22), await at(0.5, 0.5), { lift: false });
  await touch(page, "touchCancel", []);
  await expect.poll(left).toBe(start);
  await undoButton(page).tap();
  await expect(shapes).toHaveCount(0);
  await bar(page).getByRole("button", { name: "Redo" }).tap();
  await expect(shapes).toHaveCount(1);

  // The corner is taken from 14 px beside it.
  await tap(page, await at(0.27, 0.22));
  const size = async () => (await shapes.first().boundingBox())!;
  const small = await size();
  const corner = await on(shapes.first(), 1, 1);
  await drag(page, { x: corner.x + 10, y: corner.y + 10 }, { x: corner.x + 60, y: corner.y + 50 });
  // It ends where the finger ends; a guide nearby may take the last few pixels.
  await expect.poll(async () => Math.abs((await size()).width - small.width - 50)).toBeLessThan(12);
  await expect
    .poll(async () => Math.abs((await size()).height - small.height - 40))
    .toBeLessThan(12);

  // Two at once, without a keyboard.
  await draw(await at(0.1, 0.7), await at(0.4, 0.9));
  await expect(shapes).toHaveCount(2);
  await tap(page, await at(0.2, 0.22));
  await bar(page).getByRole("button", { name: "Select more" }).tap();
  await tap(page, await at(0.25, 0.8));
  await bar(page).getByRole("button", { name: "Delete" }).tap();
  await expect(shapes).toHaveCount(0);
  await undoButton(page).tap();
  await expect(shapes).toHaveCount(2);
});

/** A white photo on a page, as the only picture there. */
async function photograph(page: Page) {
  await createProject(page, "Photo");
  await sidebar(page);
  await page.getByRole("tab", { name: "Assets" }).tap();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).tap();
  const data = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 400;
    c.height = 300;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 400, 300);
    return c.toDataURL().split(",")[1]!;
  });
  await (await chooser).setFiles({
    name: "white.png",
    mimeType: "image/png",
    buffer: Buffer.from(data, "base64"),
  });
  await page.getByRole("button", { name: /^Insert white/ }).tap();
  const picture = canvas(page).locator("img");
  await expect(picture).toHaveAttribute("src", /^blob:/);
  if (phone(page) && (await page.locator(".sheet-grip").isVisible()))
    await page.locator(".sheet-grip").getByRole("button").tap();
  return picture;
}

test("a photo: the pen paints, the hand rests, fingers move the picture", async ({ page }) => {
  test.setTimeout(120_000);
  const picture = await photograph(page);
  const slow = await on(picture);
  // Two taps far apart choose the picture; two quick ones open it.
  await tapTwice(page, slow, 0.45);
  await expect(box(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("photo-stage")).toHaveCount(0);
  await tapTwice(page, await on(picture));
  const stage = page.getByTestId("photo-stage");
  await expect(stage).toBeVisible();
  await expect(stage).toHaveAttribute("aria-busy", "false");

  const dark = () =>
    page.locator(".ph-canvas").evaluate((el: HTMLCanvasElement) => {
      const c = document.createElement("canvas");
      c.width = el.width;
      c.height = el.height;
      const g = c.getContext("2d")!;
      g.drawImage(el, 0, 0);
      const { data } = g.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3]! > 200 && data[i]! < 90 && data[i + 1]! < 90 && data[i + 2]! < 90) n++;
      return n;
    });
  // One tool of a set: a radio, as in photo.spec.ts.
  const brush = page.getByRole("radio", { name: "Brush", exact: true });
  const folded = !(await brush.isVisible());
  if (folded) await press1(page, "Tools");
  await brush.tap();
  if (folded && (await brush.isVisible())) await press1(page, "Tools");
  await expect(brush).toBeVisible({ visible: !folded });
  await page.waitForTimeout(300);
  const clean = await dark();
  const middle = await on(stage, 0.5, 0.5);
  const hand = { x: middle.x + 40, y: middle.y + 90 };
  await pen(page, "down", { x: middle.x - 60, y: middle.y }, 0.8);
  await touch(page, "touchStart", [hand]);
  for (let i = 1; i <= 8; i++) {
    await pen(page, "move", { x: middle.x - 60 + i * 12, y: middle.y }, 0.8);
    await touch(page, "touchMove", [{ x: hand.x - i * 6, y: hand.y - i * 6 }]);
  }
  await pen(page, "up", { x: middle.x + 36, y: middle.y });
  await touch(page, "touchEnd", []);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect.poll(dark).toBeGreaterThan(clean + 50);
  // One line of the pen: one step, and none from the hand.
  await page.waitForTimeout(700);
  await tap(page, middle, { x: middle.x + 70, y: middle.y });
  await expect.poll(dark).toBeLessThanOrEqual(clean + 5);

  await pinch(page, middle, 2);
  expect(await steady(page)).toEqual([1, 0, 0, 0, 0]);
});

test("a photo opens without a double tap as well", async ({ page }) => {
  const picture = await photograph(page);
  await tap(page, await on(picture));
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  if (!(await inspector.isVisible())) await press1(page, "Inspector");
  await inspector.getByRole("button", { name: "Edit photo" }).tap();
  await expect(page.getByTestId("photo-stage")).toBeVisible();
  // The way out is on the screen too.
  await expect(page.getByRole("button", { name: "Done" })).toBeInViewport({ ratio: 1 });
});

test("panels, turning the device, and targets a finger can hit", async ({ page }) => {
  await createProject(page, "Turn");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1");
  await tap(page, await on(heading));
  await expect(box(page)).toBeVisible();

  await press1(page, "Inspector");
  const panel = page.getByRole("complementary", { name: "Inspector" });
  await expect(panel).toBeVisible();
  await page.waitForTimeout(400);
  // The canvas keeps its own room beside or above the panel, and what is selected stays in sight.
  const view = (await page.locator(".canvas-scroll").boundingBox())!;
  const side = (await panel.boundingBox())!;
  const apartBy = Math.max(side.y - (view.y + view.height), side.x - (view.x + view.width));
  expect(apartBy).toBeGreaterThanOrEqual(-1);
  // The page that filled the canvas fits beside the panel now.
  if (!phone(page))
    await expect
      .poll(async () => {
        const at = (await page.locator('iframe[title="Page preview"]').boundingBox())!;
        const room = (await page.locator(".canvas-scroll").boundingBox())!;
        return at.x + at.width <= room.x + room.width + 1;
      })
      .toBe(true);
  const h = await on(heading);
  expect(h.y).toBeGreaterThan(view.y);
  expect(h.y).toBeLessThan(view.y + view.height);

  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.height, height: size.width });
  await page.waitForTimeout(500);
  await expect(box(page)).toBeVisible();
  const turned = (await page.locator(".canvas-scroll").boundingBox())!;
  const now = await on(heading);
  expect(now.y).toBeGreaterThan(turned.y);
  expect(now.y).toBeLessThan(turned.y + turned.height);
  await page.setViewportSize(size);
  await page.waitForTimeout(500);
  await press1(page, "Inspector");
  await expect(panel).toBeHidden();

  for (const [width, height] of phone(page)
    ? [
        [360, 740],
        [390, 844],
        [430, 932],
        [740, 360],
        [932, 430],
      ]
    : [
        [820, 1180],
        [1180, 820],
      ]) {
    await page.setViewportSize({ width: width!, height: height! });
    await page.waitForTimeout(250);
    const wrong = await page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth) out.push("scrolls sideways");
      const own = ".topbar button, .touch-bar button, .canvas-zoom button, .toolbar .tool";
      for (const el of document.querySelectorAll<HTMLElement>(own)) {
        const r = el.getBoundingClientRect();
        if (!el.checkVisibility() || r.width === 0) continue;
        const name = el.getAttribute("aria-label") ?? el.textContent;
        if (r.width < 40 || r.height < 40) out.push(`${name}: ${r.width}x${r.height}`);
        const rolls = el.closest(".toolbar, .topbar-scroll");
        if (!rolls && (r.left < -1 || r.right > innerWidth + 1)) out.push(`${name}: cut off`);
      }
      return out;
    });
    expect(wrong, `${width}x${height}`).toEqual([]);
  }
});

test("a film: a layer is moved, the time is dragged and stretched", async ({ page }) => {
  test.setTimeout(120_000);
  await createProject(page, "Film");
  await sidebar(page);
  await press1(page, "New composition");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).tap();
  await press1(page, "Add layer");
  await page.getByRole("menuitem", { name: "Rectangle", exact: true }).tap();
  const clip = page.getByTestId("bar-Rectangle");
  await expect(clip).toBeVisible();
  await page.waitForTimeout(600);

  // The layer lies in the middle of the stage.
  const picture = page.getByRole("img", { name: / preview$/ });
  const frame = page.getByTestId("selection-outline");
  await expect(frame).toBeVisible();
  const place = async () => (await on(frame)).x;
  const x = await place();
  const from = await on(picture);
  await drag(page, from, { x: from.x + 50, y: from.y });
  await expect.poll(place).toBeGreaterThan(x + 30);
  await undoButton(page).tap();
  await expect.poll(place).toBeCloseTo(x, 0);

  // Two fingers stretch the time around the place between them; nothing is edited by it.
  const long = (await clip.boundingBox())!.width;
  await pinch(page, await on(page.getByTestId("ruler")), 2);
  await expect.poll(async () => (await clip.boundingBox())!.width).toBeGreaterThan(long * 1.6);
  expect(await steady(page)).toEqual([1, 0, 0, 0, 0]);

  // One finger on the ruler moves the playhead.
  const clock = page.locator(".tl-time");
  const ruler = page.getByTestId("ruler");
  await tap(page, await on(ruler, 0.2));
  const early = await clock.inputValue();
  await drag(page, await on(ruler, 0.2), await on(ruler, 0.8));
  await expect.poll(() => clock.inputValue()).not.toBe(early);
});
