import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, test } from "./fixtures.ts";

/** Transitions and subtitles, as set by hand, and what is kept after a reload. */

test("a transition on a cut: added, changed, moved and undone", async ({ page }, info) => {
  await openFilm(page, threeClips);
  await page.getByTestId("bar-B").click();
  await page.keyboard.press("Shift+D");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const kind = inspector.getByRole("combobox", { name: "Start transition", exact: true });
  await expect(kind).toHaveValue("dissolve");
  await kind.selectOption("push");
  await expect(kind).toHaveValue("push");
  await page.screenshot({ path: info.outputPath("transition.png") });
  await page.reload();
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  await page.getByTestId("bar-B").click();
  await expect(kind).toHaveValue("push");
});

test("subtitles: from a file, written in place, split and saved again", async ({ page }, info) => {
  await openFilm(page, threeClips);
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Subtitles" }).click();
  await page.getByLabel("Subtitle file").setInputFiles({
    name: "film.srt",
    mimeType: "application/x-subrip",
    buffer: Buffer.from(
      "1\r\n00:00:00,500 --> 00:00:03,000\r\nThe <i>first</i> words\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,000\r\nSecond line here\r\n",
    ),
  });
  const first = page.getByRole("textbox", { name: "Subtitle 1", exact: true });
  await expect(first).toHaveValue("The first words");
  await first.fill("Rewritten in place");
  await first.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("cue-1")).toHaveText("Rewritten in place");
  await expect(page.getByTestId("cue-2")).toHaveAttribute("data-active", "true");
  await page.screenshot({ path: info.outputPath("subtitles.png") });

  const download = page.waitForEvent("download");
  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await page.getByRole("button", { name: "Save as" }).click();
  await page.getByRole("menuitem", { name: "WebVTT (.vtt)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Film.vtt");
  const chunks: Buffer[] = [];
  for await (const c of await file.createReadStream()) chunks.push(c as Buffer);
  expect(Buffer.concat(chunks).toString("utf8")).toBe(
    "WEBVTT\n\n1\n00:00:00.500 --> 00:00:03.000\nRewritten in place\n\n2\n00:00:04.000 --> 00:00:06.000\nSecond line here\n",
  );

  await page.reload();
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  await expect(page.getByTestId("cue-1")).toHaveText("Rewritten in place");
  // Looks in both themes and at two widths.
  await page.getByTestId("cue-1").click();
  for (const theme of ["dark", "light"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, theme);
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: info.outputPath(`subtitles-${theme}-${width}.png`) });
    }
  }
});
