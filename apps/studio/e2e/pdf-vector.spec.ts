/**
 * The ordinary PDF: shapes and words instead of a picture of the page. It is drawn again with
 * Mozilla's reader and compared with the page itself, and its words are read back.
 */
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { BACKDROP, FOLDER, FRAME, SCRIPTS, WEB } from "./pdf-designs.ts";
import { addresses, compare, exported, meaning, words } from "./pdf-tools.ts";

test.describe.configure({ timeout: 240_000 });
test.skip(BUILT, NEEDS_SOURCES);

/** One word of the frame that is missing is three times as much. */
const LIMIT = 0.001;

test("a frame full of effects looks the same in the PDF, and its words are words", async ({
  page,
}) => {
  const made = await exported(page, FRAME);
  const off = await compare(page, made, 1, "frame");
  const text = await words(made);
  for (const part of [
    "Real words that wrap over",
    "Gradient",
    "Outline",
    "Underlined gypsy text",
    "Inside a turned box",
    "UPPER AND SPACED",
    "Frosted glass",
  ]) {
    expect(text).toContain(part);
  }
  expect(off).toBeLessThan(LIMIT);
  // Only what a PDF cannot say became a picture.
  expect(made.warnings.join(" ")).not.toMatch(/font that cannot|Outlines|patterns/);
});

test("a web page and a leaflet keep their looks, their words and their links", async ({ page }) => {
  const web = await exported(page, WEB);
  expect(await compare(page, web, 1, "web")).toBeLessThan(LIMIT);
  const said = await words(web);
  for (const part of ["Boats leave at nine", "Tickets are sold on the pier", "See the times"]) {
    expect(said).toContain(part);
  }
  expect(await addresses(web)).toEqual(["https://harbour.example/times"]);
  expect(web.warnings.join(" ")).not.toContain("font that cannot");

  const leaflet = await exported(page, FOLDER);
  for (const n of [1, 2]) expect(await compare(page, leaflet, n, "leaflet")).toBeLessThan(LIMIT);
  expect(await words(leaflet)).toContain("Six routes for every season");
  expect(await words(leaflet, 2)).toContain("follows the river for two hours");
  expect(await addresses(leaflet)).toEqual(["https://walks.example/"]);
  expect(leaflet.warnings).toEqual([]);
});

test("a photo behind a page is in the picture and in the PDF", async ({ page }) => {
  const made = await exported(page, BACKDROP);
  const [r, g, b] = await page.evaluate(async (png) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${png}`)).blob(),
    );
    // The average of a part without letters, which are white.
    const c = new OffscreenCanvas(200, 200).getContext("2d")!;
    c.drawImage(image, 0, 0);
    const { data } = c.getImageData(0, 0, 200, 200);
    return [0, 1, 2].map((k) => {
      let sum = 0;
      for (let i = k; i < data.length; i += 4) sum += data[i]!;
      return sum / (data.length / 4);
    });
  }, made.pngs[0]!);
  // Dark blue to green, not the white below it.
  expect(Math.max(r!, g!, b!)).toBeLessThan(200);
  expect(await compare(page, made, 1, "backdrop")).toBeLessThan(LIMIT);
  expect(await words(made)).toContain("Harbour lights");
  expect(made.warnings).toEqual([]);
});

test("words from the right stay words, joined and in order", async ({ page }) => {
  const made = await exported(page, SCRIPTS);
  expect(await compare(page, made, 1, "scripts")).toBeLessThan(LIMIT);
  const said = (await words(made)).replace(/([(]) | ([)])/g, "$1$2");
  expect(said).toContain("שלום עולם 2024 (Rune) היום");
  expect(said).toContain("مرحبا بالعالم");
  expect(said).toContain("الكتاب الجديد");
  expect(made.warnings).toEqual([]);
});

test("a reader is told what is a heading, a link and a picture, and in which language", async ({
  page,
}) => {
  const web = await meaning(await exported(page, WEB));
  expect(web.lang).toBe("en");
  expect(web.tagged).toBe(true);
  expect(web.bookmarks).toEqual([
    ["Boats leave at nine", ["North pier", "South pier", "Dry dock"]],
  ]);
  const said = web.parts.filter((p) => /^H\d$|^Link$|^Figure$/.test(p.role));
  expect(said).toEqual([
    { role: "H1", text: "Boats leave at nine" },
    { role: "Link", text: "See the times" },
    { role: "H3", text: "North pier" },
    { role: "H3", text: "South pier" },
    { role: "H3", text: "Dry dock" },
    { role: "Figure", text: "", alt: "The harbour in the evening" },
  ]);
  // Every word of the page belongs to a part, and is read once.
  const read = web.parts.map((p) => p.text).join(" ");
  expect(read.match(/Repairs of wooden boats/g)).toHaveLength(1);
  expect(web.outside).toBe("");
  expect(web.title).toBe("Harbour");
});
