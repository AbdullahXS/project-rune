import type { Locator, Page } from "@playwright/test";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, test } from "./fixtures.ts";

/** Cutting a film as an editor does: by hand on the timeline and to the frame from the keyboard. */

const box = async (l: Locator) =>
  (await l.boundingBox()) as { x: number; y: number; width: number; height: number };
const field = (page: Page, name: string) =>
  page
    .getByRole("complementary", { name: "Inspector" })
    .getByRole("textbox", { name, exact: true });

async function expectSpan(page: Page, name: string, start: string, end: string) {
  await page.getByTestId(`bar-${name}`).click();
  await expect(field(page, "Layer start")).toHaveValue(start);
  await expect(field(page, "Layer end")).toHaveValue(end);
}

test("ripple, roll and slide by hand and by keyboard", async ({ page }, info) => {
  await openFilm(page, threeClips);
  const tools = page.getByRole("group", { name: "Cutting tools" });
  await page.getByTestId("bar-A").click();

  // Two seconds off the end by hand; the rest follows, and one undo brings all of it back.
  await tools.getByRole("button", { name: "Ripple" }).click();
  const a = await box(page.getByTestId("bar-A"));
  await page.mouse.move(a.x + a.width - 3, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 - 3, a.y + a.height / 2, { steps: 5 });
  await expect(page.getByRole("textbox", { name: "Frames to move" })).toHaveValue(/^-(49|50|51)$/);
  await page.screenshot({ path: info.outputPath("ripple.png") });
  await page.mouse.up();
  const b = await box(page.getByTestId("bar-B"));
  const a2 = await box(page.getByTestId("bar-A"));
  expect(Math.abs(b.x - (a2.x + a2.width))).toBeLessThan(1.5);
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("v");
  await expectSpan(page, "B", "00:04:00", "00:08:00");

  // To the frame: five single presses are one step.
  await page.getByTestId("bar-A").click();
  await page.keyboard.press("Shift+B");
  await expect(tools.getByRole("button", { name: "Ripple" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (let i = 0; i < 5; i++) await page.keyboard.press("Alt+ArrowLeft");
  await expect(field(page, "Layer end")).toHaveValue("00:03:20");
  await page.keyboard.press("v");
  await expectSpan(page, "C", "00:07:20", "00:11:20");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field(page, "Layer start")).toHaveValue("00:08:00");

  // A typed number rolls the cut between B and C.
  await page.getByTestId("bar-B").click();
  await page.keyboard.press("Shift+N");
  const frames = page.getByRole("textbox", { name: "Frames to move" });
  await frames.fill("+10");
  await frames.press("Enter");
  await expect(field(page, "Layer end")).toHaveValue("00:08:10");
  await page.keyboard.press("Escape");
  await page.getByTestId("bar-B").click();
  await page.keyboard.press("Escape");
  await expectSpan(page, "C", "00:08:10", "00:12:00");

  // Deleting B closes the time it took.
  await page.getByTestId("bar-B").click();
  await page.keyboard.press("Shift+Delete");
  await expect(page.getByTestId("bar-B")).toHaveCount(0);
  await expectSpan(page, "C", "00:04:00", "00:07:15");
});
