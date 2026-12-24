import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, switchTheme, undo } from "./helpers.ts";

test.describe.configure({ timeout: 90_000 });

const SHOTS = "../../.tmp/picture";
const theme = (page: Page) => switchTheme(page);
const amount = (page: Page, name: string) => page.getByRole("textbox", { name: `${name} value` });

/** A landscape with a white sky: something to brighten, cut out and crop. */
const scene = (page: Page, width: number, height: number) =>
  page
    .evaluate(
      ([w, h]) => {
        const c = document.createElement("canvas");
        c.width = w!;
        c.height = h!;
        const g = c.getContext("2d")!;
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, w!, h!);
        const hill = (y: number, colour: string, shift: number) => {
          g.fillStyle = colour;
          g.beginPath();
          g.moveTo(0, h!);
          for (let x = 0; x <= w!; x += w! / 80) {
            g.lineTo(x, h! * (y + 0.09 * Math.sin((x / w!) * 7 + shift)));
          }
          g.lineTo(w!, h!);
          g.fill();
        };
        hill(0.5, "#7d9bb5", 0);
        hill(0.65, "#4c7a5a", 2);
        hill(0.82, "#23422f", 4);
        g.fillStyle = "#e8a13a";
        g.beginPath();
        g.arc(w! * 0.7, h! * 0.25, h! * 0.11, 0, 7);
        g.fill();
        return c.toDataURL("image/png").split(",")[1]!;
      },
      [width, height],
    )
    .then((data) => Buffer.from(data, "base64"));

async function placed(page: Page, width = 900, height = 600) {
  await createProject(page, "Picture");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "hills.png",
    mimeType: "image/png",
    buffer: await scene(page, width, height),
  });
  await page.getByRole("button", { name: /^Insert hills/ }).click();
  const img = canvas(page).locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/);
  await img.click();
  return { img, panel: page.getByRole("region", { name: "Edit picture" }) };
}

/** Colour and opacity the page really shows, in shares of the picture. */
const pixel = (page: Page, x: number, y: number) =>
  canvas(page)
    .locator("img")
    .evaluate(
      async (img: HTMLImageElement, [x, y]) => {
        await img.decode();
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const g = c.getContext("2d")!;
        g.drawImage(img, x! * img.naturalWidth, y! * img.naturalHeight, 1, 1, 0, 0, 1, 1);
        return [...g.getImageData(0, 0, 1, 1).data];
      },
      [x, y],
    );
const settled = (page: Page) =>
  expect(page.getByRole("region", { name: "Edit picture" })).toHaveAttribute("aria-busy", "false");

test("guided: looks from the person's own picture, strength, before and after", async ({
  page,
}) => {
  const { img, panel } = await placed(page);
  const before = await pixel(page, 0.5, 0.95);
  await panel.getByRole("button", { name: "Golden" }).click();
  await expect(panel.getByRole("button", { name: "Golden" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await settled(page);
  await expect.poll(async () => (await pixel(page, 0.5, 0.95))[0]).toBeGreaterThan(before[0]!);
  const strong = (await pixel(page, 0.5, 0.95))[0]!;

  // A weaker look is still the same look.
  const strength = panel.getByRole("slider", { name: "Strength" });
  await strength.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("PageDown");
  await settled(page);
  await expect.poll(async () => (await pixel(page, 0.5, 0.95))[0]).toBeLessThan(strong);
  await expect(panel.getByRole("button", { name: "Golden" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Holding the button shows the untouched picture; letting go returns.
  const changed = await img.getAttribute("src");
  const button = panel.getByRole("button", { name: "Hold to see the original" });
  await button.scrollIntoViewIfNeeded();
  const hold = (await button.boundingBox())!;
  await page.mouse.move(hold.x + 10, hold.y + 10);
  await page.mouse.down();
  await expect(img).not.toHaveAttribute("src", changed!);
  expect(await pixel(page, 0.5, 0.95)).toEqual(before);
  await page.mouse.up();
  await expect(img).toHaveAttribute("src", changed!);

  await panel.getByRole("button", { name: "Heart" }).click();
  await expect(img).toHaveCSS("clip-path", /polygon/);
  await page.mouse.move(700, 800);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/guided-light.png` });
  await theme(page);
  await panel.getByRole("region", { name: "Shape" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/guided-dark.png` });
  for (const [width, height] of [
    [1280, 800],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await panel.getByRole("region", { name: "Mood" }).scrollIntoViewIfNeeded();
    // Nothing in the panel is wider than the panel.
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/guided-${width}.png` });
  }
});

test("advanced: exact values, one undo step, background removed and kept on reload", async ({
  page,
}) => {
  const { img, panel } = await placed(page);
  await advancedMode(page);
  const before = await pixel(page, 0.5, 0.95);
  const original = await img.getAttribute("src");

  // Dragging shows the change on the page at once; letting go is one step.
  const track = panel.getByRole("group", { name: "Exposure" });
  await track.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await track.boundingBox())!;
  const y = box.y + box.height - 9;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, y, { steps: 6 });
  await expect.poll(async () => (await pixel(page, 0.5, 0.95))[1]).toBeGreaterThan(before[1]!);
  await page.mouse.up();
  await settled(page);
  await expect.poll(async () => (await pixel(page, 0.5, 0.95))[1]).toBeGreaterThan(before[1]!);
  await undo(page);
  await expect(img).toHaveAttribute("src", original!);
  await expect(amount(page, "Exposure")).toHaveValue("0");

  await amount(page, "Temperature").fill("60");
  await amount(page, "Temperature").press("Enter");
  await settled(page);
  await expect
    .poll(async () => {
      const [r, , b] = await pixel(page, 0.5, 0.95);
      return r! - b!;
    })
    .toBeGreaterThan(before[0]! - before[2]! + 5);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/advanced-light.png` });

  await panel.getByRole("button", { name: "Remove a colour", exact: true }).first().click();
  await panel.getByRole("button", { name: "Remove a colour", exact: true }).last().click();
  await settled(page);
  await expect.poll(async () => (await pixel(page, 0.05, 0.05))[3]).toBe(0);
  expect((await pixel(page, 0.5, 0.95))[3]).toBe(255);
  await theme(page);
  await panel.getByRole("region", { name: "Remove a colour" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/advanced-dark.png` });

  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(img).toHaveAttribute("src", /^blob:/);
  await expect.poll(async () => (await pixel(page, 0.05, 0.05))[3]).toBe(0);
  await img.click();
  await advancedMode(page);
  await expect(amount(page, "Temperature")).toHaveValue("60");
});

test("crop to a ratio, straighten, replace and reduce", async ({ page }) => {
  const { img, panel } = await placed(page, 3000, 2000);
  await panel.getByRole("button", { name: "Crop", exact: true }).click();
  await panel.getByRole("button", { name: "1:1" }).click();
  await expect(panel.getByRole("spinbutton", { name: "Crop width %" })).toHaveValue("67");
  const corner = (await panel.locator('[data-at="se"]').boundingBox())!;
  await page.mouse.move(corner.x + 7, corner.y + 7);
  await page.mouse.down();
  await page.mouse.move(corner.x - 40, corner.y - 40, { steps: 5 });
  await page.mouse.up();
  // Still a square on the page.
  const frame = canvas(page).locator("span:has(> .rp-v)");
  const shape = await frame.evaluate((el) => getComputedStyle(el).aspectRatio);
  expect(Number.parseFloat(shape)).toBeCloseTo(1, 1);
  const square = (await frame.boundingBox())!;
  expect(square.width / square.height).toBeCloseTo(1, 1);
  await amount(page, "Straighten").fill("8");
  await amount(page, "Straighten").press("Enter");
  await expect(img).toHaveCSS("transform", /matrix/);
  // However long the panel is, the window itself never scrolls and keeps its menu bar.
  const scrolled = await page.evaluate(() => {
    window.scrollTo(0, 500);
    return window.scrollY;
  });
  expect(scrolled).toBe(0);
  await page.screenshot({ path: `${SHOTS}/crop-light.png` });
  await theme(page);
  await page.screenshot({ path: `${SHOTS}/crop-dark.png` });
  await panel.getByRole("button", { name: "Done" }).click();

  const size = await frame.boundingBox();
  const old = await img.getAttribute("src");
  await panel.getByRole("button", { name: "More for this picture" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Replace…" }).click();
  await (await chooser).setFiles({
    name: "other.png",
    mimeType: "image/png",
    buffer: await scene(page, 1600, 1600),
  });
  await expect(img).not.toHaveAttribute("src", old!);
  const after = (await frame.boundingBox())!;
  expect(after.width).toBeCloseTo(size!.width, 0);
  expect(after.height).toBeCloseTo(size!.height, 0);

  await panel.getByRole("button", { name: "More for this picture" }).click();
  await page.getByRole("menuitem", { name: "Reduce file size…" }).click();
  const dialog = page.getByRole("dialog", { name: "Reduce file size" });
  await expect(dialog.getByRole("status")).toContainText("% smaller");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/reduce-dark.png` });
  await dialog.getByRole("button", { name: "Reduce" }).click();
  await expect(dialog).toBeHidden();
});

test("two colours of one's own, and a mask from a shape in the project", async ({ page }) => {
  const { img, panel } = await placed(page);
  await advancedMode(page);
  const original = await img.getAttribute("src");
  await panel.getByRole("button", { name: "Two colours", exact: true }).last().click();
  const colour = async (name: string, hex: string) => {
    await panel.getByRole("button", { name }).click();
    const field = page.getByRole("textbox", { name: `${name} hex` });
    await field.fill(hex);
    await field.press("Enter");
    await page.waitForTimeout(300);
    if (await field.isVisible()) await page.keyboard.press("Escape");
    await expect(field).toBeHidden();
  };
  await colour("Dark colour", "#200040");
  await colour("Light colour", "#ffe000");
  await settled(page);
  const near = async (at: [number, number], want: number[], by: number) =>
    expect
      .poll(async () => {
        const got = await pixel(page, ...at);
        return Math.max(...want.map((v, i) => Math.abs(v - got[i]!)));
      })
      .toBeLessThan(by);
  // White becomes the light colour; what is between lies on the line between the two.
  await near([0.05, 0.05], [255, 224, 0], 14);
  const [r, g, b] = await pixel(page, 0.5, 0.95);
  const k = (r! - 0x20) / (255 - 0x20);
  expect(k).toBeLessThan(0.5);
  expect(Math.abs(g! - 224 * k)).toBeLessThan(16);
  expect(Math.abs(b! - 64 * (1 - k))).toBeLessThan(16);
  await page.screenshot({ path: `${SHOTS}/duotone.png` });

  // Half strength lets the picture through; off is the untouched file again.
  await amount(page, "Two colours").fill("50");
  await amount(page, "Two colours").press("Enter");
  await settled(page);
  await near([0.05, 0.05], [255, 240, 128], 16);
  await panel.getByRole("button", { name: "Off", exact: true }).click();
  await settled(page);
  await expect(img).toHaveAttribute("src", original!);

  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.getByRole("button", { name: "Triangle shape", exact: true }).click();
  await expect(canvas(page).locator(".rv")).toHaveCount(1);
  await page.keyboard.press("Delete");
  await expect(canvas(page).locator(".rv")).toHaveCount(0);
  await img.click();
  await panel.getByRole("button", { name: "Cut to shape", exact: true }).click();
  await panel.getByRole("button", { name: "Another vector…" }).click();
  await page.getByRole("menuitem", { name: "Triangle" }).click();
  await expect(img).toHaveCSS("clip-path", /polygon/);
  // The tip is at the top, the base at the bottom.
  const inside = await img.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [
      [0.5, 0.2],
      [0.5, 0.9],
      [0.08, 0.9],
      [0.08, 0.2],
      [0.92, 0.2],
    ].map(([u, v]) => el.ownerDocument.elementFromPoint(x + u! * width, y + v! * height) === el);
  });
  expect(inside).toEqual([true, true, true, false, false]);
  await page.screenshot({ path: `${SHOTS}/mask-vector.png` });
  await undo(page);
  await expect(img).toHaveCSS("clip-path", "none");
});
