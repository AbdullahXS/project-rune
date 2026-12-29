/** TEMPORARY. The screens of a mouse with the styles before and after: not one pixel may differ. */
import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(150_000);
const old = ["touch", "photo", "projects"].map((n) => [
  n,
  readFileSync(`../../.tmp/old/${n}.css`, "utf8"),
]);
const swap = (page: Page) =>
  page.evaluate((sheets) => {
    let n = 0;
    for (const [name, css] of sheets as [string, string][]) {
      const el = document.querySelector<HTMLStyleElement>(
        `style[data-vite-dev-id$="/${name}.css"]`,
      );
      if (!el) continue;
      n++;
      const now = el.textContent ?? "";
      el.textContent = el.dataset.kept ?? css;
      el.dataset.kept = now;
    }
    return n;
  }, old);
async function same(page: Page, name: string) {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.mouse.move(720, 2);
    await page.waitForTimeout(700);
    const shoot = () => page.screenshot({ animations: "disabled", caret: "hide" });
    const after = await shoot();
    const again = await shoot();
    const n = await swap(page);
    await page.waitForTimeout(400);
    const before = await shoot();
    await swap(page);
    await page.waitForTimeout(200);
    const f = `${process.env.RUNE_SHOTS}/same-${name}-${theme}`;
    writeFileSync(`${f}-after.png`, after);
    if (!after.equals(before)) writeFileSync(`${f}-before.png`, before);
    console.log(
      `SAME ${name} ${theme}: ${after.equals(before)} (still: ${after.equals(again)}, sheets ${n})`,
    );
    expect.soft(n).toBeGreaterThan(0);
    expect.soft(after.equals(before), `${name} ${theme}`).toBe(true);
  }
}
test("editor, dialog, drawing", async ({ page }) => {
  await createProject(page, "Same");
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").click();
  await same(page, "editor");
  await page.getByRole("button", { name: "Export", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await same(page, "export");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.getByRole("button", { name: "Rectangle shape", exact: true }).click();
  await canvas(page).locator(".rv").last().dblclick();
  await expect(page.getByTestId("vector-editor")).toBeVisible();
  await same(page, "drawing");
  await page.goto("/");
  await expect(page.getByText("Same", { exact: true }).first()).toBeVisible();
  await same(page, "start");
});
test("film", async ({ page }) => {
  await openFilm(page, threeClips);
  await page.getByTestId("bar-A").click();
  await same(page, "film");
});
test("photo", async ({ page }) => {
  await createProject(page, "Photo");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC",
      "base64",
    ),
  });
  await page.getByRole("button", { name: /^Insert dot/ }).click();
  await canvas(page).locator("img").dblclick();
  await expect(page.getByTestId("photo-stage")).toHaveAttribute("aria-busy", "false");
  await same(page, "photo");
});
