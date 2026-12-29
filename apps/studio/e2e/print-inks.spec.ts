/** Inks of their own, fifty badges on sheets, a box for the press, and the print preview. */
import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { unzlibSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";
import { BADGES, BOX } from "./pdf-designs.ts";
import { exported } from "./pdf-tools.ts";

const OUT = "test-results/pdf";
mkdirSync(OUT, { recursive: true });
test.describe.configure({ timeout: 240_000 });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined, showOpenFilePicker: undefined });
  });
});

function streams(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  return [...raw.matchAll(/FlateDecode \/Length (\d+) >>\nstream\n/g)]
    .map((m) => {
      const from = m.index + m[0].length;
      return Buffer.from(unzlibSync(bytes.subarray(from, from + Number(m[1])))).toString("latin1");
    })
    .join("\n");
}

test("fifty badges on sheets, with an ink of their own", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  const print = {
    ppi: 96,
    bleed: 3,
    slug: 5,
    crop: true,
    registration: true,
    layout: "nup",
    paper: "a4",
    gap: 6,
    repeat: false,
    colour: "cmyk",
    inkLimit: 300,
    overprint: true,
    spots: true,
  };
  const made = await exported(page, BADGES, { format: "print", print }, 10);
  for (const [i, png] of made.pngs.entries())
    await writeFile(`${OUT}/badge-screen-${i + 1}.png`, Buffer.from(png, "base64"));
  const bytes = Buffer.from(made.pdf, "base64");
  await writeFile(`${OUT}/badges.pdf`, bytes);
  const raw = bytes.toString("latin1");
  expect(raw).toContain("/Separation /Harbour#20Orange /DeviceCMYK");
  expect(raw).toMatch(/\/C1 \[0 0\.78 0\.88 0\.02\]/);
  expect(streams(bytes)).toMatch(/\/CSP0 cs 1 scn/);
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  let text = "";
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    text += items.map((i) => ("str" in i ? i.str : "")).join("|");
  }
  for (const name of ["Ada Okafor", "Lin Tanaka", "Tim Moreau"]) expect(text).toContain(name);
  expect(text.match(/Print Days/g)).toHaveLength(50);
  expect(made.warnings).toEqual([]);
});

/** How often the drawing that is used most is placed: the box. */
function copiesIn(bytes: Buffer): number {
  const uses = new Map<string, number>();
  for (const [name] of streams(bytes).matchAll(/\/X\d+ Do/g)) {
    uses.set(name, (uses.get(name) ?? 0) + 1);
  }
  return Math.max(...uses.values());
}

async function openPanel(page: Page, name: string) {
  await page.getByRole("button", { name: "More panels" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  const panel = page.getByRole("dialog", { name });
  await expect(panel).toBeVisible();
  return panel;
}

test("a sheet of boxes for the press, each line an ink that overprints", async ({ page }) => {
  await createProject(page, "Boxes");
  const panel = await openPanel(page, "Packaging");
  await panel.getByRole("radio", { name: "On a sheet" }).click();
  await expect(panel.getByRole("status")).toHaveText(/^\d+ on a sheet/);
  const count = Number.parseInt((await panel.getByRole("status").innerText()).split(" ")[0]!, 10);
  await page.screenshot({ path: `${OUT}/press-panel.png` });
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Save sheet as PDF" }).click();
  const bytes = await readFile((await (await download).path())!);
  await writeFile(`${OUT}/press-sheet.pdf`, bytes);
  const raw = bytes.toString("latin1");
  for (const ink of ["CutContour", "Crease", "Glue"]) expect(raw).toContain(`/Separation /${ink} `);
  expect(raw).toContain("/OP true /op true /OPM 1");
  expect(copiesIn(bytes)).toBe(count);
  // 1000 by 700 mm, as chosen.
  const pdf = await getDocument({ data: new Uint8Array(bytes) }).promise;
  const [, , width] = (await pdf.getPage(1)).view;
  expect(width).toBeCloseTo((1000 / 25.4) * 72, 0);
});

test("the same sheet with the artwork on every box", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  const made = await exported(page, BOX);
  const bytes = Buffer.from(made.extra!, "base64");
  await writeFile(`${OUT}/press-artwork.pdf`, bytes);
  await writeFile(`${OUT}/press-artwork-screen.png`, Buffer.from(made.pngs[0]!, "base64"));
  const pdf = await getDocument({ data: new Uint8Array(bytes) }).promise;
  const sheet = await pdf.getPage(1);
  const { items } = await sheet.getTextContent();
  const titles = items.flatMap((i) =>
    "str" in i && /Harbour/.test(i.str) ? [{ up: i.transform[3] > 0 }] : [],
  );
  const copies = copiesIn(bytes);
  // 302 by 300 mm with its bleed: three across and two down on 1000 by 700 mm, edge and gaps kept.
  expect(copies).toBe(6);
  // The words are words on every copy, also on those that stand on their heads.
  expect(titles.length % copies).toBe(0);
  expect(titles.length).toBeGreaterThanOrEqual(copies * 2);
  expect(titles.some((t) => t.up) && titles.some((t) => !t.up)).toBe(true);
  // A photo is stored for the box, not for every copy.
  expect(bytes.length).toBeLessThan(6_000_000);
});

test("a box that is too large for the sheet: said in a sentence, and no empty file", async ({
  page,
}) => {
  await createProject(page, "Shoes");
  const panel = await openPanel(page, "Packaging");
  await panel.getByRole("button", { name: "Mailer" }).click();
  await panel
    .getByRole("combobox", { name: "Common sizes" })
    .selectOption({ label: "Shoes 330 × 200 × 120" });
  await panel.getByRole("radio", { name: "On a sheet" }).click();
  const status = panel.getByRole("status");
  await expect(status).toHaveText(
    /^This box does not fit the sheet, it needs at least \d+ × \d+ mm\.$/,
  );
  await page.screenshot({ path: `${OUT}/press-too-large.png` });
  const pdf = panel.getByRole("button", { name: "Save sheet as PDF" });
  const svg = panel.getByRole("button", { name: "Save sheet as SVG" });
  await expect(pdf).toBeDisabled();
  await expect(svg).toBeDisabled();
  // A smaller box brings both back.
  await panel
    .getByRole("combobox", { name: "Common sizes" })
    .selectOption({ label: "Small parcel 200 × 140 × 50" });
  await expect(status).toHaveText(/^\d+ on a sheet/);
  await expect(pdf).toBeEnabled();
  await expect(svg).toBeEnabled();
});

for (const scheme of ["dark", "light"] as const) {
  test(`the page as it will be printed, in its real size, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await createProject(page, "Preview");
    await page.keyboard.press("Control+k");
    await page.getByRole("searchbox", { name: "Search commands" }).fill("print preview");
    await page.getByRole("menuitem", { name: /Print preview/ }).click();
    const panel = page.getByRole("dialog", { name: "Print preview" });
    const picture = panel.locator("canvas[data-drawn]");
    await expect(picture).toBeVisible({ timeout: 60_000 });
    await panel.getByText("Mark what cannot be printed").click();
    await expect(panel.locator(".pp-lost").first()).toHaveText(/printed|changes clearly/);
    await page.screenshot({ path: `${OUT}/preview-${scheme}.png` });

    await panel.getByRole("radio", { name: "Real size" }).click();
    await expect(panel.getByText("This screen has not been measured yet.")).toBeVisible();
    await panel.getByRole("button", { name: "Measure the screen" }).click();
    const slider = panel.getByRole("slider", { name: "As wide as a bank card" });
    await slider.focus();
    await slider.press("PageUp");
    const card = (await panel.locator(".pp-card").boundingBox())!;
    expect(card.width / card.height).toBeCloseTo(85.6 / 53.98, 1);
    await page.screenshot({ path: `${OUT}/measure-${scheme}.png` });
    await panel.getByRole("button", { name: "Done" }).click();
    await expect(panel.getByText("This screen has not been measured yet.")).toHaveCount(0);
    // The page is now as many times wider than the card as it is on paper.
    await expect
      .poll(async () => {
        const box = await picture.boundingBox();
        const mm = Number.parseFloat((await panel.getByText(/ mm$/).last().innerText()) || "0");
        return box ? Math.abs(box.width / card.width - mm / 85.6) : 1;
      })
      .toBeLessThan(0.02);
  });
}
