/** Right-to-left and mixed text: the canvas and every export put the same words in the same places. */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";

test.describe.configure({ timeout: 180_000 });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined, showOpenFilePicker: undefined });
  });
});

const HEBREW = "שלום עולם 2024 (Rune) היום";
const ARABIC = "مرحبا بالعالم";

async function sheet(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Scripts");
  await page.getByText("Document", { exact: true }).last().click();
  await page.getByRole("combobox", { name: "Size" }).selectOption("a4");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(canvas(page).locator("section")).toHaveCSS("width", "794px", { timeout: 40_000 });
}

/** A text box with `words`, typed as a person would. */
async function write(page: Page, words: string) {
  await page.keyboard.press("t");
  const b = (await canvas(page).locator("section").first().boundingBox())!;
  const at = (x: number, y: number) =>
    [b.x + (x * b.width) / 794, b.y + (y * b.width) / 794] as const;
  await page.mouse.move(...at(80, 80));
  await page.mouse.down();
  await page.mouse.move(...at(560, 400), { steps: 8 });
  await page.mouse.up();
  await expect(canvas(page).locator("[data-rune-editing]")).toBeVisible();
  await page.keyboard.press("Control+a");
  for (const [i, line] of words.split("\n").entries()) {
    if (i) await page.keyboard.press("Enter");
    await page.keyboard.insertText(line);
  }
}

/** Left and right edges of each given word on the canvas. */
const places = (page: Page, words: string[]) =>
  canvas(page)
    .locator("p")
    .first()
    .evaluate((el, list) => {
      const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
      return list.map((word) => {
        const node = nodes.find((n) => n.data.includes(word))!;
        const range = el.ownerDocument.createRange();
        range.setStart(node, node.data.indexOf(word));
        range.setEnd(node, node.data.indexOf(word) + word.length);
        const r = range.getBoundingClientRect();
        return { left: r.left, right: r.right };
      });
    }, words);

async function exported(page: Page, format: string): Promise<Buffer> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: new RegExp(`^${format}`) }).check();
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const bytes = await readFile((await (await download).path())!);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Export" })).toHaveCount(0);
  return bytes;
}
const unpacked = (bytes: Buffer, name: RegExp): string => {
  if (bytes[0] !== 0x50) return bytes.toString("utf8");
  const found = Object.entries(unzipSync(bytes)).find(([path]) => name.test(path))!;
  return new TextDecoder().decode(found[1]);
};
async function pdfText(bytes: Buffer): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const file = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const content = await (await file.getPage(1)).getTextContent();
  return content.items
    .map((i) => ("str" in i ? i.str : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

test("Hebrew with numbers and Latin words is the same on the canvas and in every export", async ({
  page,
  context,
}) => {
  await sheet(page);
  await write(page, `${HEBREW}\nHello world`);
  const text = canvas(page).locator("p").first();
  // Already while typing, the first letter decides.
  await expect(text).toHaveAttribute("dir", "rtl");
  await page.keyboard.press("Escape");
  await expect(text).toHaveAttribute("dir", "rtl");
  await expect(text.locator(".rl").nth(1)).toHaveAttribute("dir", "ltr");

  // Read from the right: שלום, עולם, the year, the bracketed name, היום.
  const [first, second, year, name, last] = await places(page, [
    "שלום",
    "עולם",
    "2024",
    "Rune",
    "היום",
  ]);
  expect(first!.left).toBeGreaterThan(second!.right - 1);
  expect(second!.left).toBeGreaterThan(year!.right - 1);
  expect(year!.left).toBeGreaterThan(name!.right - 1);
  expect(name!.left).toBeGreaterThan(last!.right - 1);

  const svg = unpacked(await exported(page, "SVG"), /\.svg$/);
  const pieces = [...svg.matchAll(/<tspan[^>]*>([^<]*)</g)].map((m) => m[1]);
  expect(pieces).toContain("שלום עולם");
  expect(pieces).toContain("2024");
  expect(pieces).toContain("Rune");
  expect(svg).toContain('direction="rtl" unicode-bidi="embed"');
  // Opened by itself, every piece starts where it was measured and the order is the canvas's.
  const viewer = await context.newPage();
  await viewer.setContent(svg.replace(/^<\?xml[^>]*>/, ""));
  const drawn = await viewer.locator("tspan").evaluateAll((spans) =>
    spans.map((s) => {
      const el = s as SVGTSpanElement;
      const ends = [0, el.getNumberOfChars() - 1].flatMap((i) => [
        el.getStartPositionOfChar(i).x,
        el.getEndPositionOfChar(i).x,
      ]);
      // A right-to-left piece begins at its right end.
      return {
        text: el.textContent!,
        x: Number(el.getAttribute("x")),
        start: el.getAttribute("direction") === "rtl" ? Math.max(...ends) : Math.min(...ends),
      };
    }),
  );
  await viewer.close();
  for (const piece of drawn) {
    expect(Math.abs(piece.start - piece.x), piece.text).toBeLessThan(3);
  }

  const pdf = await pdfText(await exported(page, "PDF"));
  // Found and copied in the order it is read; a reader may set the brackets apart.
  expect(pdf.replace(/([(]) | ([)])/g, "$1$2")).toContain(HEBREW);
  expect(pdf).toContain("היום");
  expect(pdf).toContain("Hello world");

  const site = unpacked(await exported(page, "Website"), /index\.html$/);
  expect(site).toContain('<html lang="en">');
  expect(site).toMatch(/<p [^>]*dir="rtl"/);

  const slides = unpacked(await exported(page, "PowerPoint"), /slide1\.xml$/);
  expect(slides).toContain('rtl="1"');
  expect(slides).toContain('lang="he-IL"');
  expect(slides).toContain(HEBREW);

  const mail = unpacked(await exported(page, "Email HTML"), /\.html$/);
  expect(mail).toContain('dir="rtl"');
});

test("Arabic keeps its direction setting, mirrored alignment and caret", async ({ page }) => {
  await sheet(page);
  await write(page, ARABIC);
  await page.keyboard.press("Escape");
  const text = canvas(page).locator("p").first();
  await expect(text).toHaveAttribute("dir", "rtl");
  // Nothing was chosen, so it starts at the right.
  const word = ARABIC.split(" ")[0]!;
  const box = (await text.boundingBox())!;
  const edges = async () => (await places(page, [word]))[0]!;
  const frame = await text.evaluate((el) => el.getBoundingClientRect().right);
  expect(Math.abs((await edges()).right - frame)).toBeLessThan(2);
  expect(box.width).toBeGreaterThan(200);

  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("radio", { name: "Left to right" }).click();
  await expect(text).toHaveAttribute("dir", "ltr");
  await inspector.getByRole("radio", { name: "Right to left" }).click();
  await expect(text).toHaveAttribute("dir", "rtl");
  // "Left" on a right-to-left text is its end, and turns round with the direction.
  await inspector.getByRole("radio", { name: "Left", exact: true }).click();
  await expect(text).toHaveCSS("text-align", "end");
  await inspector.getByRole("radio", { name: "Left to right" }).click();
  await expect(text).toHaveCSS("text-align", "end");
  await expect(inspector.getByRole("radio", { name: "Right", exact: true })).toBeChecked();

  // The caret moves as it is seen: at the start of a right-to-left line, Left goes forward.
  await inspector.getByRole("radio", { name: "Right to left" }).click();
  await text.dblclick();
  await expect(canvas(page).locator("[data-rune-editing]")).toBeVisible();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.insertText("X");
  await page.keyboard.press("Escape");
  await expect(text).toHaveText(`${ARABIC[0]}X${ARABIC.slice(1)}`);
});
