import { readFile, writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { expect, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  switchTheme,
  undo,
} from "./helpers.ts";

const SHOTS = process.env.RUNE_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
test.setTimeout(120_000);
const css = (page: Page, selector: string, prop: string) =>
  canvas(page)
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const bar = (page: Page) => page.getByRole("toolbar", { name: "Text formatting" });

async function start(page: Page, name: string) {
  await createProject(page, name);
  await insertSection(page, PATTERNS.hero);
}
/** Opens a text for typing with other words in it. */
async function edit(page: Page, selector: string, words: string) {
  const el = canvas(page).locator(selector).first();
  await el.dblclick();
  await expect(canvas(page).locator("[data-rune-editing]")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(words);
  return el;
}
/** Selects the last letters with the keyboard. */
async function selectBack(page: Page, letters: number) {
  for (let i = 0; i < letters; i++) await page.keyboard.press("Shift+ArrowLeft");
}

test("words of a heading are formatted by keyboard, each step undone on its own", async ({
  page,
}) => {
  await start(page, "Rich text");
  const before = await canvas(page).locator("h1").first().textContent();
  const h1 = await edit(page, "h1", "Plain bright words");
  await selectBack(page, 5);
  await page.keyboard.press("ControlOrMeta+I");
  await page.keyboard.press("ControlOrMeta+U");
  await expect(h1.locator("em")).toHaveText("words");
  await shot(page, "bar");

  // Undo inside the edit takes back one action.
  await page.keyboard.press("ControlOrMeta+Z");
  await expect
    .poll(() => h1.locator("em").evaluate((el) => (el as HTMLElement).style.textDecoration))
    .toBe("");
  await page.keyboard.press("ControlOrMeta+Y");

  await page.keyboard.press("Enter");
  await expect(canvas(page).locator("[data-rune-editing]")).toHaveCount(0);
  await expect(h1).toHaveText("Plain bright words");
  await expect(h1.locator("em")).toHaveCSS("text-decoration-line", "underline");

  // And so does undo afterwards: underline, italic, typing.
  await undo(page);
  await expect(h1.locator("em")).toHaveText("words");
  await expect(h1.locator("em")).toHaveCSS("text-decoration-line", "none");
  await undo(page);
  await expect(h1.locator("em")).toHaveCount(0);
  await expect(h1).toHaveText("Plain bright words");
  await undo(page);
  await expect(h1).toHaveText(before ?? "");
});

test("the bar gives a range its own size, colour, weight and link", async ({ page }) => {
  await start(page, "Bar");
  const p = await edit(page, "p", "Read the guide today");
  await selectBack(page, 5);
  const size = bar(page).getByRole("textbox", { name: "Size" });
  await size.fill("40");
  await bar(page).getByRole("button", { name: "Bold" }).click();
  await expect(p.locator("strong")).toHaveText("today");
  await expect(p.locator("strong")).toHaveCSS("font-size", "40px");
  await expect(p).not.toHaveCSS("font-size", "40px");

  // The rest of the words keep the keyboard: a link on "guide".
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await selectBack(page, 5);
  await page.keyboard.press("ControlOrMeta+K");
  const address = page.getByRole("combobox", { name: "Link address" });
  await address.fill("javascript:alert(1)");
  await address.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Not an address");
  await address.fill("example.com/guide");
  await address.press("Enter");
  await expect(p.locator("a")).toHaveAttribute("href", "https://example.com/guide");

  // Escape ends the edit and keeps it; undo takes it back.
  await page.keyboard.press("Escape");
  await expect(p).not.toHaveAttribute("contenteditable");
  await expect(p.locator("a")).toHaveText("guide");
  await undo(page);
  await expect(p.locator("a")).toHaveCount(0);
});

test("typed lines, lists and pasted formatting", async ({ page }) => {
  await start(page, "Paste");
  const p = await edit(page, "p", "One");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Two");
  await p.evaluate((el) => {
    const data = new DataTransfer();
    data.setData(
      "text/html",
      `<p>, <b>bold</b> <a href="javascript:alert(1)" onclick="alert(1)">bad</a> <a href="https://example.com/">good</a><script>window.__pwned=1</script><img src=x onerror="alert(1)"></p>`,
    );
    data.setData("text/plain", "plain");
    const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    // Firefox leaves the data out of a paste that a script makes; a real one has it.
    Object.defineProperty(paste, "clipboardData", { value: data });
    el.dispatchEvent(paste);
  });
  await bar(page).getByRole("button", { name: "Bulleted list" }).click();
  const list = canvas(page).locator("ul[data-rune-id]").first();
  await expect(list.locator("li")).toHaveText(["One", /^Two, ?bold bad good$/]);
  await expect(list.locator("strong")).toHaveText("bold");
  await expect(list.locator("a")).toHaveCount(1);
  await expect(canvas(page).locator("img[src=x], script")).toHaveCount(0);

  await undo(page);
  await expect(canvas(page).locator("ul[data-rune-id]")).toHaveCount(0);
});

test("the panel changes only the selected words while there are any", async ({ page }) => {
  await start(page, "Ranged");
  await advancedMode(page);
  const h1 = await edit(page, "h1", "Quiet loud");
  const whole = await css(page, "h1", "font-size");
  await selectBack(page, 4);
  const type = page.getByRole("region", { name: "Selected words" });
  await type.getByRole("textbox", { name: "Size", exact: true }).fill("90");
  await type.getByRole("button", { name: /^Weight/ }).click();
  await page.getByRole("menuitem", { name: /^Medium/ }).click();
  const run = h1.locator("[data-rune-run]");
  await expect(run).toHaveText("loud");
  await expect(run).toHaveCSS("font-size", "90px");
  await expect(run).toHaveCSS("font-weight", "500");
  await expect(h1).toHaveCSS("font-size", whole);
});

test("advanced: exact type for several texts at once, at one screen size", async ({ page }) => {
  await start(page, "Advanced type");
  await advancedMode(page);
  const h1 = canvas(page).locator("h1").first();
  const p = canvas(page).locator("p").first();
  await h1.click();
  await p.click({ modifiers: ["Shift"] });
  const type = page.getByRole("region", { name: "Typography" });
  const size = type.getByRole("textbox", { name: "Size", exact: true });
  await expect(size).toHaveAttribute("placeholder", "Mixed");
  await shot(page, "advanced-mixed");
  await size.fill("10*3");
  await expect(h1).toHaveCSS("font-size", "30px");
  await expect(p).toHaveCSS("font-size", "30px");
  await size.press("Shift+ArrowUp");
  await expect(p).toHaveCSS("font-size", "40px");

  await page.getByRole("radio", { name: "Mobile 390" }).click();
  await size.fill("22");
  await expect(h1).toHaveCSS("font-size", "22px");
  await page.getByRole("radio", { name: "Desktop 1440" }).click();
  await expect(h1).toHaveCSS("font-size", "40px");

  await type.getByRole("button", { name: "More type settings" }).click();
  const more = page.getByRole("dialog", { name: "More type settings" });
  await more.getByRole("radio", { name: "Small capitals" }).click();
  await expect(h1).toHaveCSS("font-variant-caps", "small-caps");
  await page.keyboard.press("Escape");
  await type.getByRole("textbox", { name: "Letter spacing" }).fill("10");
  await expect(p).toHaveCSS("letter-spacing", "4px");
});

test("fonts: search, a real weight, and undo in one step", async ({ page }) => {
  await start(page, "Fonts");
  await advancedMode(page);
  const h1 = canvas(page).locator("h1").first();
  await h1.click();
  const before = await css(page, "h1", "font-family");
  const type = page.getByRole("region", { name: "Typography" });
  await type.getByRole("button", { name: /^Font:/ }).click();
  const fonts = page.getByRole("dialog", { name: "Font" });
  await expect(fonts.getByRole("group", { name: "In this design" })).toBeVisible();
  await page.waitForTimeout(SHOTS ? 1500 : 0);
  await shot(page, "fonts");
  await fonts.getByRole("combobox", { name: "Search fonts" }).fill("lobster");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => css(page, "h1", "font-family")).toContain("Lobster");
  await page.keyboard.press("Enter");
  await expect(fonts).toHaveCount(0);
  await expect.poll(() => css(page, "h1", "font-family")).toContain("Lobster");
  // Lobster has one weight; no fake bold.
  await expect(h1).toHaveCSS("font-weight", "400");
  await undo(page);
  await expect.poll(() => css(page, "h1", "font-family")).toBe(before);
});

test("text styles: save this look, use it elsewhere, update it, detach", async ({ page }) => {
  await start(page, "Styles");
  await advancedMode(page);
  const h1 = canvas(page).locator("h1").first();
  const p = canvas(page).locator("p").first();
  await h1.click();
  const type = page.getByRole("region", { name: "Typography" });
  const size = type.getByRole("textbox", { name: "Size", exact: true });
  await size.fill("71");
  const open = () => type.getByRole("button", { name: "Text style" }).click();
  await open();
  await shot(page, "styles");
  await page.getByRole("textbox", { name: "New style name" }).fill("Banner");
  await page.keyboard.press("Enter");
  await expect(type.getByRole("button", { name: "Text style" })).toHaveText("Banner");

  await p.click();
  await open();
  await page.getByRole("option", { name: "Banner" }).click();
  await expect(p).toHaveCSS("font-size", "71px");

  await h1.click();
  await size.fill("55");
  await expect(type.getByRole("button", { name: "Text style" })).toContainText("Edited");
  await open();
  await page.getByRole("button", { name: "Update Banner" }).click();
  await expect(p).toHaveCSS("font-size", "55px");

  await open();
  await page.getByRole("button", { name: "Detach" }).click();
  await expect(type.getByRole("button", { name: "Text style" })).toHaveText("No style");
  await expect(h1).toHaveCSS("font-size", "55px");
});

test("rare settings: columns, cut lines, features, outline, gradient, underline", async ({
  page,
}) => {
  await start(page, "Rare");
  await advancedMode(page);
  const h1 = canvas(page).locator("h1").first();
  await h1.click();
  await page
    .getByRole("region", { name: "Typography" })
    .getByRole("button", { name: "Underline" })
    .click();
  await page.getByRole("button", { name: "More type settings" }).click();
  const more = page.getByRole("dialog", { name: "More type settings" });
  await more.getByRole("radio", { name: "Wavy" }).click();
  await more.getByRole("textbox", { name: "Line thickness" }).fill("8");
  await more.getByRole("button", { name: "Even figures" }).click();
  await more.getByRole("button", { name: "Set 2", exact: true }).click();
  await more.getByRole("textbox", { name: "Outline width" }).fill("2");
  await more.getByRole("textbox", { name: "Cut after lines" }).fill("1");
  await shot(page, "rare");
  await expect(h1).toHaveCSS("text-decoration-style", "wavy");
  await expect(h1).toHaveCSS("font-feature-settings", '"ss02", "tnum"');
  await expect(h1).toHaveCSS("-webkit-text-stroke-width", "2px");
  await expect(h1).toHaveCSS("-webkit-line-clamp", "1");
  await more.getByRole("button", { name: "Add gradient" }).click();
  await expect(h1).toHaveCSS("background-clip", /^text/);
  await shot(page, "rare-gradient");
});

test("guided: looks on the person's own words, sliders with words", async ({ page }) => {
  await start(page, "Guided type");
  await page.getByRole("radio", { name: "Guided" }).click();
  const h1 = canvas(page).locator("h1").first();
  await h1.click();
  const size = await css(page, "h1", "font-size");
  const looks = page.getByRole("radiogroup", { name: "Type look" });
  await expect(looks.getByRole("radio")).toHaveCount(6);
  await page.waitForTimeout(SHOTS ? 1500 : 0);
  await shot(page, "guided");
  await looks.getByRole("radio", { name: "Label" }).click();
  await expect(h1).toHaveCSS("text-transform", "uppercase");
  await expect(h1).toHaveCSS("font-size", size);
  await expect(looks.getByRole("radio", { name: "Label" })).toBeChecked();
  await undo(page);
  await expect(h1).toHaveCSS("text-transform", "none");

  // Any size: arrows go pixel by pixel, the number takes sums.
  const slider = page.getByRole("slider", { name: "Text size" });
  await slider.press("ArrowRight");
  await expect(h1).toHaveCSS("font-size", `${Number.parseFloat(size) + 1}px`);
  await page.getByRole("textbox", { name: "Custom size" }).fill("30+7");
  await expect(h1).toHaveCSS("font-size", "37px");

  const height = Number.parseFloat(await css(page, "h1", "line-height"));
  const air = page.getByRole("slider", { name: "Air" });
  await air.press("End");
  await expect
    .poll(async () => Number.parseFloat(await css(page, "h1", "line-height")))
    .toBeGreaterThan(height * 1.1);
  await page.getByRole("slider", { name: "Boldness" }).press("Home");
  expect(Number(await css(page, "h1", "font-weight"))).toBeLessThan(400);
});

test("readability is measured, and the fix is shown before it is made", async ({ page }) => {
  await start(page, "Readable");
  await advancedMode(page);
  const p = canvas(page).locator("p").first();
  await p.click();
  const read = page.getByRole("region", { name: "Readability" });
  await expect(read).toContainText("Contrast");
  const colour = page.getByRole("button", { name: /^Colour: / });
  await colour.click();
  const hex = page.getByRole("textbox", { name: "Colour hex" });
  await hex.fill("#ededed");
  await page.keyboard.press("Escape");
  const pale = "rgb(237, 237, 237)";
  await expect(p).toHaveCSS("color", pale);
  const fix = read.getByRole("button", { name: "Fix" });
  await fix.hover();
  await expect(p).not.toHaveCSS("color", pale);
  await shot(page, "read-fix");
  await page.mouse.move(700, 400);
  await expect(p).toHaveCSS("color", pale);
  await fix.click();
  await expect(p).not.toHaveCSS("color", pale);
  await expect(fix).toHaveCount(0);
  await undo(page);
  await expect(p).toHaveCSS("color", pale);
});

test("match takes the type look of the text that is clicked", async ({ page }) => {
  await start(page, "Match");
  await advancedMode(page);
  const h1 = canvas(page).locator("h1").first();
  const p = canvas(page).locator("p").first();
  await p.click();
  const from = await Promise.all(
    ["font-size", "font-weight", "color"].map((k) => css(page, "h1", k)),
  );
  const own = await css(page, "p", "font-size");
  const match = page.getByRole("button", { name: "Match another text" });
  await match.click();
  await h1.hover();
  await expect(p).toHaveCSS("font-size", from[0] ?? "");
  await page.keyboard.press("Escape");
  await expect(p).toHaveCSS("font-size", own);

  await match.click();
  await h1.click();
  await expect(p).toHaveCSS("font-size", from[0] ?? "");
  await expect(p).toHaveCSS("font-weight", from[1] ?? "");
  await expect(p).toHaveCSS("color", from[2] ?? "");
  // The clicked text was only asked, not selected.
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toHaveValue(
    (await p.textContent()) ?? "",
  );
  await undo(page);
  await expect(p).toHaveCSS("font-size", own);
});

test("formatted words stay formatted through plain edits and a reload", async ({ page }) => {
  await start(page, "Export text");
  const h1 = await edit(page, "h1", "Now even brighter");
  await selectBack(page, 8);
  await page.keyboard.press("ControlOrMeta+I");
  await page.keyboard.press("ControlOrMeta+K");
  await page.getByRole("combobox", { name: "Link address" }).fill("https://example.com/");
  await page.keyboard.press("Enter");
  await expect(h1.locator("a")).toHaveText("brighter");
  await page.keyboard.press("Enter");
  await expect(canvas(page).locator("[data-rune-editing]")).toHaveCount(0);
  // Clicking the link selects its heading and never leaves the page.
  await h1.locator("a").click();
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toHaveValue(
    "Now even brighter",
  );
  // Changing the plain words in the panel keeps what still fits.
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Now much brighter");
  await expect(h1.locator("a")).toHaveText("brighter");
  await page.reload();
  await expect(h1.locator("a")).toHaveCSS("font-style", "italic");
  await expect(h1.locator("a")).toHaveAttribute("href", "https://example.com/");
});

test("text box: fixed height aligns, auto width stays on one line", async ({ page }) => {
  await start(page, "Text box");
  await advancedMode(page);
  const h1 = canvas(page).locator("h1").first();
  await h1.click();
  const type = page.getByRole("region", { name: "Typography" });
  const height = async () => (await h1.boundingBox())?.height ?? 0;
  const two = await height();
  await type.getByRole("radio", { name: "Auto width" }).click();
  await expect.poll(height).toBeLessThan(two * 0.6);
  await undo(page);
  await expect.poll(height).toBe(two);
  await type.getByRole("radio", { name: "Fixed size" }).click();
  await type.getByRole("radio", { name: "Bottom" }).click();
  await expect(h1).toHaveCSS("align-content", /end$/);
});

for (const width of [1280, 1920]) {
  test(`type tools at ${width}, light and dark`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : 1080 });
    await start(page, "Look");
    for (const theme of ["light", "dark"]) {
      if (theme === "dark") await switchTheme(page);
      for (const mode of ["Guided", "Advanced"]) {
        await page.getByRole("radio", { name: mode }).click();
        await canvas(page).locator("p").first().click();
        const line = page.getByRole("region", { name: "Readability" });
        await line.scrollIntoViewIfNeeded();
        await page.waitForTimeout(SHOTS ? 900 : 0);
        await shot(page, `${mode}-${theme}-${width}`);
        const panel = page.locator(".tx").first();
        expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      }
      const p = await edit(page, "p", "Words in the bar");
      await expect(bar(page)).toBeVisible();
      await shot(page, `bar-${theme}-${width}`);
      await page.keyboard.press("Escape");
      await expect(p).not.toHaveAttribute("contenteditable");
    }
  });
}

test("formatted text, lists and set type look the same in website, PNG and SVG", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Rich export");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.locator('iframe[title="Page preview"]').waitFor();
  await advancedMode(page);
  const frame = canvas(page);
  await page.getByRole("radio", { name: "Text" }).click();
  await frame.locator("section").click({ position: { x: 100, y: 100 } });
  const text = page.getByRole("textbox", { name: "Text", exact: true });
  const own = frame.locator("section [data-rune-id]").last();
  await page.keyboard.press("Escape");
  await own.click();
  await text.fill(
    "First the plain words\nthen a bright idea\nand E=mc2 at the end of a rather long line",
  );
  await page
    .getByRole("region", { name: "Typography" })
    .getByRole("textbox", { name: "Size", exact: true })
    .fill("44");
  await own.dblclick();
  await expect(frame.locator("[data-rune-editing]")).toHaveCount(1);
  const words = async (from: number, letters: number) => {
    // To the start of the text, which has keys of its own on a Mac.
    await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home");
    for (let i = 0; i < from; i++) await page.keyboard.press("ArrowRight");
    for (let i = 0; i < letters; i++) await page.keyboard.press("Shift+ArrowRight");
  };
  await words(10, 5);
  await page.keyboard.press("ControlOrMeta+B");
  await page.keyboard.press("ControlOrMeta+I");
  await words(29, 6);
  await page.keyboard.press("ControlOrMeta+U");
  await bar(page).getByRole("textbox", { name: "Size" }).fill("70");
  await page.keyboard.press("Escape");
  await words(49, 1);
  await bar(page).getByRole("button", { name: "More formatting" }).click();
  await page.getByRole("button", { name: "Superscript" }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await bar(page).getByRole("button", { name: "Numbered list" }).click();
  const list = frame.locator("ol[data-rune-id]");
  await expect(list.locator("li")).toHaveCount(3);
  await expect(list.locator("strong")).toHaveText("plain");
  await expect(list.locator("sup")).toHaveText("2");
  await expect(list.locator("[data-rune-run]", { hasText: "bright" })).toHaveCSS(
    "font-size",
    "70px",
  );

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const save = async (format: RegExp) => {
    await page.getByRole("radio", { name: format }).check();
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await page.getByRole("button", { name: "Export file" }).click();
    return readFile((await (await download).path()) as string);
  };
  const png = await save(/^PNG/);
  const svg = await save(/^SVG/);
  const site: Record<string, Uint8Array> = {
    ...unzipSync(await save(/^Website/)),
    "page.svg": svg,
  };
  const origin = new URL(baseURL as string).origin;
  await page.context().route(`${origin}/__site/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__site/", "");
    const kind = {
      html: "text/html",
      css: "text/css",
      svg: "image/svg+xml",
      js: "text/javascript",
    }[path.split(".").at(-1) ?? ""];
    const body = site[path];
    return body
      ? route.fulfill({
          body: Buffer.from(body),
          contentType: kind ?? "application/octet-stream",
        })
      : route.fulfill({ status: 404, body: "" });
  });
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: 1080, height: 1080 });
  const seen: Buffer[] = [];
  for (const file of ["index.html", "page.svg"]) {
    await viewer.goto(`${origin}/__site/${file}`);
    await viewer.evaluate(() => document.fonts.ready);
    seen.push(await viewer.screenshot());
  }
  const [html, vector] = seen as [Buffer, Buffer];
  if (SHOTS) {
    await writeFile(`${SHOTS}/export-html.png`, html);
    await writeFile(`${SHOTS}/export-svg.png`, vector);
    await writeFile(`${SHOTS}/export-png.png`, png);
  }
  /** Of the pixels that have ink in either picture, the share that visibly differs. */
  const differing = (a: Buffer, b: Buffer) =>
    page.evaluate(
      async (both) => {
        const [p, q] = await Promise.all(
          both.map(async (data) => {
            const image = await createImageBitmap(
              new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
                type: "image/png",
              }),
            );
            const pen = new OffscreenCanvas(1080, 1080).getContext("2d");
            pen?.drawImage(image, 0, 0);
            return pen?.getImageData(0, 0, 1080, 1080).data ?? [];
          }),
        );
        let ink = 0;
        let off = 0;
        for (let i = 0; i < (p?.length ?? 0); i += 4) {
          const [x, y] = [p?.[i] ?? 0, q?.[i] ?? 0];
          if (x < 200 || y < 200) ink++;
          if (Math.abs(x - y) > 80) off++;
        }
        return ink > 1000 ? off / ink : 1;
      },
      [a.toString("base64"), b.toString("base64")],
    );
  expect(await differing(html, png)).toBeLessThan(0.1);
  expect(await differing(html, vector)).toBeLessThan(0.25);
});
