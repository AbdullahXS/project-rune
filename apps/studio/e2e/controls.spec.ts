/** The shared controls: words stand in the middle of their button, and every list is Rune's own. */
import { expect, type Page, test } from "@playwright/test";

const home = async (page: Page) => {
  await page.goto("/");
  const start = page.getByRole("button", { name: /^New project/ }).first();
  await expect(start).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return start;
};

/** How far the middle of the drawn capitals lies below the middle of the button, in pixels. */
async function offCentre(page: Page, size: number, height: number): Promise<number> {
  await page.evaluate(
    ([s, h]) => {
      document.querySelector("#ink")?.remove();
      const el = document.createElement("button");
      el.id = "ink";
      el.className = "btn";
      el.style.cssText = `position:fixed;left:8px;top:8px;z-index:9999;height:${h}px;background:#fff;color:#000;font-size:${s}px`;
      el.textContent = "HEH";
      document.body.append(el);
    },
    [size, height],
  );
  const clip = { x: 8, y: 8, width: 60, height };
  const png = (await page.screenshot({ clip })).toString("base64");
  const [top, bottom, all] = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(img, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, img.width, img.height);
    let lo = img.height;
    let hi = 0;
    for (let y = 3; y < img.height - 3; y++)
      for (let x = 8; x < img.width - 8; x++)
        if ((px[(y * img.width + x) * 4] ?? 255) < 120) {
          lo = Math.min(lo, y);
          hi = Math.max(hi, y + 1);
        }
    return [lo, hi, img.height] as const;
  }, png);
  return ((top + bottom - all) / 2 / all) * height;
}

for (const scale of [1, 1.25, 2]) {
  test.describe(`at ${scale * 100} %`, () => {
    test.use({ deviceScaleFactor: scale });
    test("words stand in the middle of their button", async ({ page }) => {
      await home(page);
      for (const size of [11, 12, 13, 14, 15])
        for (const height of [28, 36]) {
          const off = await offCentre(page, size, height);
          // Letters lie on whole pixels, so half a pixel and its rounding remain.
          expect(Math.abs(off), `${size}px in ${height}px: ${off.toFixed(2)}`).toBeLessThan(0.7);
        }
    });
  });
}

test("a dropdown opens a list that looks like a menu, by mouse and by key", async ({ page }) => {
  await (await home(page)).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.goto("/#/");
  const sort = page.getByLabel("Sort projects");
  await sort.click();
  const list = await sort.evaluate((el) => {
    const s = getComputedStyle(el, "::picker(select)");
    return { open: el.matches(":open"), radius: s.borderRadius, shadow: s.boxShadow };
  });
  expect(list.open).toBe(true);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(sort).toHaveValue("name");

  await page.getByRole("button", { name: "More", exact: true }).first().click();
  const menu = await page.getByRole("menu").evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: s.borderRadius, shadow: s.boxShadow };
  });
  expect({ radius: list.radius, shadow: list.shadow }).toEqual(menu);
});
