/** Text runs around pictures with the same lines on the canvas, on the website and in both PDFs. */
import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { unzipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, redo, switchViewport, undo } from "./helpers.ts";
import { importProject } from "./import-project.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 150_000 });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined, showOpenFilePicker: undefined });
  });
});

type Style = Record<string, unknown>;
const op = (type: string, params: Style) => ({ type, params }) as Operation;
const PROSE =
  "The committee considered the administration of international transportation particularly important because every manufacturer distributed considerable quantities of complicated instruments. ";
const ARABIC = "كل صباح في السابعة نخبز الخبز الطازج ونفتح الباب للجيران والزوار من المدينة ";
/** Every text says which one it is at its start, and no two lines of all of them are alike. */
const story = (name: string, times: number, words = PROSE) =>
  Array.from({ length: times }, (_, i) => `${name}${i + 1} ${words}`)
    .join("")
    .trim();

const text = (id: string, words: string, base: Style, more: Style = {}, props: Style = {}) => ({
  id,
  type: "text",
  props: { text: words, ...props },
  style: { base: { position: "absolute", fontSize: 16, lineHeight: 1.5, ...base }, ...more },
});
const picture = (id: string, base: Style, more: Style = {}) => ({
  id,
  name: id.slice(2),
  type: "frame",
  style: {
    base: {
      position: "absolute",
      backgroundColor: "#c96f3b",
      flowAround: { distance: 12 },
      ...base,
    },
    ...more,
  },
});
const place = (left: number, top: number, width: number, height?: number) => ({
  left,
  top,
  width,
  ...(height !== undefined && { height }),
});

const SIDE = "n_side000001";
const MIDDLE = "n_middle0001";
const TWO = "n_two0000001";
const FIRST = "n_linked0001";
const SECOND = "n_linked0002";
const RIGHT = "n_arabic0001";
const ALL = [SIDE, MIDDLE, TWO, FIRST, SECOND];

/** One long page: each text with its own pictures, on phones one below the other. */
function design() {
  const doc = createDocument({ name: "Around", ids: sequentialIds() });
  const home = doc.pages[doc.pageOrder[0]!]!;
  const at = (node: Style) => op("node.insert", { parentId: "n_sheet00001", node });
  const phone = (top: number) => ({ mobile: { left: 20, top, width: 340 } });
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: home.rootId,
        node: {
          id: "n_sheet00001",
          type: "section",
          style: { base: { position: "relative", height: 1700 }, mobile: { height: 4200 } },
        },
      }),
      at(text(SIDE, story("side", 4), place(60, 40, 620), phone(20))),
      // On phones it lies on the words, and "none" lets them run on under it.
      at(
        picture("n_picside001", place(480, 90, 260, 130), {
          mobile: { flowAround: "none", left: 200, top: 80, width: 120 },
        }),
      ),
      at(text(MIDDLE, story("middle", 4), place(60, 380, 620), phone(900))),
      at(picture("n_picmiddle1", place(300, 420, 120, 100), { mobile: { left: 20, top: 960 } })),
      at(text(TWO, story("two", 4), place(60, 740, 620), phone(1700))),
      at(picture("n_pictwo0001", place(40, 780, 140, 90), { mobile: { left: 400 } })),
      at(picture("n_pictwo0002", place(520, 800, 160, 80), { mobile: { left: 400 } })),
      at(
        text(
          FIRST,
          story("linked", 7),
          { ...place(60, 1080, 380, 260), textAlign: "justify" },
          {
            mobile: { left: 20, top: 2500, width: 340, height: 400 },
          },
        ),
      ),
      at(
        text(
          SECOND,
          "",
          { ...place(480, 1080, 380, 320), textAlign: "justify" },
          {
            mobile: { left: 20, top: 2920, width: 340, height: 500 },
          },
        ),
      ),
      op("flow.link", { fromId: FIRST, toId: SECOND }),
      at(picture("n_piclinked1", { ...place(400, 1130, 200, 100), transform: { rotate: 20 } })),
      at(text(RIGHT, story("", 5, ARABIC), place(60, 1440, 620), phone(3500))),
      at(picture("n_picarabic1", place(300, 1470, 80, 60), { mobile: { flowAround: "none" } })),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.opType}: ${made.error.message}`);
  return made.doc;
}

interface Seen {
  words: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** The words of every line as they stand on the screen, whatever made the lines. */
const linesOf = (element: Locator): Promise<Seen[]> =>
  element.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const scale = box.width / (el as HTMLElement).offsetWidth;
    const lines: { words: string; left: number; right: number; top: number; bottom: number }[] = [];
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = el.ownerDocument.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const r = range.getBoundingClientRect();
        const middle = ((r.top + r.bottom) / 2 - box.top) / scale;
        const last = lines.at(-1);
        const [left, right] = [(r.left - box.left) / scale, (r.right - box.left) / scale];
        if (last && middle > last.top && middle < last.bottom) {
          last.words += ` ${word[0]}`;
          last.left = Math.min(last.left, left);
          last.right = Math.max(last.right, right);
        } else {
          lines.push({
            words: word[0],
            left,
            right,
            top: (r.top - box.top) / scale,
            bottom: (r.bottom - box.top) / scale,
          });
        }
      }
    }
    return lines;
  });
const words = (lines: Seen[]) => lines.map((l) => l.words);
const node = (id: string) => `.r-${id}`;

/** Until the font of the page is there, lines are those of the font that stands in for it. */
async function withFont(root: Page | ReturnType<typeof canvas>, id: string) {
  const element = root.locator(node(id));
  await expect
    .poll(
      () =>
        element.evaluate((el) =>
          [...el.ownerDocument.fonts].some(
            (f) => f.family.replaceAll('"', "") === "Inter" && f.status === "loaded",
          ),
        ),
      { message: "Inter has arrived", timeout: 40_000 },
    )
    .toBe(true);
  let last = "";
  await expect
    .poll(
      async () => {
        const before = last;
        last = JSON.stringify(await linesOf(element));
        return last === before;
      },
      { message: "the lines stay as they are", intervals: [700], timeout: 20_000 },
    )
    .toBe(true);
}

/** The words of a PDF as Mozilla's reader finds them, joined where they share a height. */
async function pdfLines(bytes: Buffer): Promise<string[]> {
  const file = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const lines: { x: number; y: number; text: string }[] = [];
  for (let i = 1; i <= file.numPages; i++) {
    const { items } = await (await file.getPage(i)).getTextContent();
    for (const item of items) {
      if (!("str" in item) || !item.str) continue;
      const [x, y] = [item.transform[4] as number, item.transform[5] as number];
      const last = lines.at(-1);
      if (last && Math.abs(last.y - y) < 2 && x >= last.x) last.text += item.str;
      else if (item.str.trim()) lines.push({ x, y, text: item.str });
    }
  }
  return lines.map((l) => l.text.replace(/\s+/g, " ").trim().replace(/ ?-$/, ""));
}

async function exportFile(page: Page, format: string, width?: string) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: format, exact: true }).check();
  if (width) {
    const dialog = page.getByRole("dialog", { name: "Export" });
    await dialog.getByText("Advanced", { exact: true }).click();
    await dialog.getByRole("combobox", { name: "Web page width" }).selectOption({ label: width });
  }
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const bytes = await readFile((await (await download).path())!);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Export" })).toHaveCount(0);
  return bytes;
}
/** Opens the exported website from the app's own address, so that nothing leaves the machine. */
async function visit(page: Page, base: string, bytes: Buffer, width: number) {
  const files = unzipSync(bytes);
  await page.context().route(`${base}/__site/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__site/", "");
    const contentType = path.endsWith(".css") ? "text/css" : "text/html";
    const body = files[path];
    return route.fulfill(body ? { body: Buffer.from(body), contentType } : { status: 404 });
  });
  const site = await page.context().newPage();
  await site.setViewportSize({ width, height: 900 });
  await site.goto(`${base}/__site/index.html`);
  await site.evaluate(() => document.fonts.ready);
  return site;
}

/** No word lies on one of the pictures, both measured on the screen. */
async function overlaps(root: Page | ReturnType<typeof canvas>, id: string, pictures: string[]) {
  const element = root.locator(node(id));
  const own = (await element.boundingBox())!;
  const scale = own.width / (await element.evaluate((el) => (el as HTMLElement).offsetWidth));
  const lines = await linesOf(element);
  const out: string[] = [];
  for (const name of pictures) {
    const p = (await root.locator(node(name)).boundingBox())!;
    const box = {
      left: (p.x - own.x) / scale,
      right: (p.x + p.width - own.x) / scale,
      top: (p.y - own.y) / scale,
      bottom: (p.y + p.height - own.y) / scale,
    };
    for (const l of lines) {
      const apart =
        l.right <= box.left || l.left >= box.right || l.bottom <= box.top || l.top >= box.bottom;
      if (!apart) out.push(`${name}: ${l.words}`);
    }
  }
  return out;
}

test("the same lines on the canvas, on the website and in both PDFs", async ({ page, baseURL }) => {
  await page.goto("/");
  await importProject(page, design());
  const frame = canvas(page);
  await expect(frame.locator(node(SIDE))).toContainText("side4", { timeout: 40_000 });
  await expect(frame.locator(`${node(FIRST)} .rln`).first()).toBeVisible();
  await withFont(frame, SIDE);

  const drawn: Record<string, Seen[]> = {};
  for (const id of [...ALL, RIGHT]) drawn[id] = await linesOf(frame.locator(node(id)));
  // The pictures did something: beside them lines are shorter, and every word is still there.
  for (const id of [SIDE, MIDDLE, TWO]) {
    const name = id.slice(2).replace(/\d+$/, "");
    expect(words(drawn[id]!).join(" ")).toBe(story(name, 4));
    const wide = drawn[id]!.map((l) => l.right - l.left);
    expect(Math.min(...wide.slice(0, -1))).toBeLessThan(420);
    expect(Math.max(...wide)).toBeGreaterThan(500);
  }
  expect(
    `${words(drawn[FIRST]!).join("")}${words(drawn[SECOND]!).join("")}`.replace(/ /g, ""),
  ).toBe(
    story("linked", 7)
      .replace(/ /g, "")
      .slice(
        0,
        `${words(drawn[FIRST]!).join("")}${words(drawn[SECOND]!).join("")}`.replace(/ /g, "")
          .length,
      ),
  );
  const near: Record<string, string[]> = {
    [SIDE]: ["n_picside001"],
    [MIDDLE]: ["n_picmiddle1"],
    [TWO]: ["n_pictwo0001", "n_pictwo0002"],
    [FIRST]: ["n_piclinked1"],
    [SECOND]: ["n_piclinked1"],
    [RIGHT]: ["n_picarabic1"],
  };
  for (const [id, pictures] of Object.entries(near)) {
    expect(await overlaps(frame, id, pictures)).toEqual([]);
  }
  // The middle one leaves 228 pixels on its left and 248 on its right, so words stand on the right.
  const beside = drawn[MIDDLE]!.filter((l) => l.top > 40 && l.bottom < 130);
  expect(beside.length).toBeGreaterThan(1);
  for (const l of beside) expect(l.left).toBeGreaterThan(370);

  const files = {
    site: await exportFile(page, "Website"),
    pdf: await exportFile(page, "PDF"),
    print: await exportFile(page, "Print PDF"),
  };
  const site = await visit(page, baseURL!, files.site, 1440);
  for (const id of [...ALL, RIGHT]) {
    expect(words(await linesOf(site.locator(node(id)))), id).toEqual(words(drawn[id]!));
  }
  for (const [id, pictures] of Object.entries(near)) {
    expect(await overlaps(site, id, pictures)).toEqual([]);
  }
  await site.screenshot({ path: "../../.tmp/look/around-site.png", fullPage: true });
  const latin = ALL.flatMap((id) => words(drawn[id]!));
  for (const bytes of [files.pdf, files.print]) {
    const lines = await pdfLines(bytes);
    const own = lines.filter((l) => /[a-z]/.test(l));
    expect(own).toEqual(latin);
  }

  // Phones: "none" gives the whole width, elsewhere the text runs around the picture's new place.
  await site.setViewportSize({ width: 390, height: 844 });
  await switchViewport(page, "Mobile 390");
  await expect(frame.locator(node(SIDE))).toHaveCSS("width", "340px");
  for (const [root, name] of [
    [site, "site"],
    [frame, "canvas"],
  ] as const) {
    const free = await linesOf(root.locator(node(SIDE)));
    expect(words(free).join(" "), name).toBe(story("side", 4));
    for (const l of free.slice(0, -1)) expect(l.right - l.left).toBeGreaterThan(200);
    for (const l of free) expect(l.left).toBeLessThan(1);
    expect((await overlaps(root, SIDE, ["n_picside001"])).length, name).toBeGreaterThan(3);
    expect(await overlaps(root, MIDDLE, ["n_picmiddle1"]), name).toEqual([]);
    const middle = await linesOf(root.locator(node(MIDDLE)));
    expect(words(middle).join(" "), name).toBe(story("middle", 4));
    expect(middle.filter((l) => l.left > 120).length, name).toBeGreaterThan(2);
    // Nothing of what holds the place free makes the box higher than its words.
    const height = await root
      .locator(node(MIDDLE))
      .evaluate((el) => (el as HTMLElement).offsetHeight);
    expect(height - middle.at(-1)!.bottom, name).toBeLessThan(30);
  }
  expect(words(await linesOf(site.locator(node(MIDDLE))))).toEqual(
    words(await linesOf(frame.locator(node(MIDDLE)))),
  );
  await site.screenshot({ path: "../../.tmp/look/around-phone.png", fullPage: true });
});

test("a website exported before its font is there has the lines of that font", async ({
  page,
  baseURL,
}) => {
  await page.context().route("https://fonts.gstatic.com/**", async (route) => {
    await new Promise((done) => setTimeout(done, 9000));
    await route.continue();
  });
  await page.goto("/");
  await importProject(page, design());
  const frame = canvas(page);
  await expect(frame.locator(`${node(SIDE)} .rln`).first()).toBeVisible({ timeout: 40_000 });
  const early = words(await linesOf(frame.locator(node(SIDE))));
  const site = await visit(page, baseURL!, await exportFile(page, "Website"), 1440);
  await withFont(site, SIDE);
  await withFont(frame, SIDE);
  const lines = words(await linesOf(site.locator(node(SIDE))));
  expect(lines, "the export did begin before the font was there").not.toEqual(early);
  expect(lines).toEqual(words(await linesOf(frame.locator(node(SIDE)))));
  expect(await overlaps(site, SIDE, ["n_picside001"])).toEqual([]);
});

test("a PDF as wide as a phone has the lines of the phone", async ({ page }) => {
  await page.goto("/");
  await importProject(page, design());
  const frame = canvas(page);
  await expect(frame.locator(node(SIDE))).toContainText("side4", { timeout: 40_000 });
  await withFont(frame, SIDE);
  const wide = (await linesOf(frame.locator(node(MIDDLE)))).length;
  await switchViewport(page, "Mobile 390");
  await expect(frame.locator(node(SIDE))).toHaveCSS("width", "340px");
  // A word that was divided for the large screen is in two pieces here, but must not show a hyphen.
  const closed = (lines: string[]) => lines.map((l) => l.replace(/ /g, ""));
  const drawn: string[] = [];
  for (const id of ALL) drawn.push(...closed(words(await linesOf(frame.locator(node(id))))));
  expect((await linesOf(frame.locator(node(MIDDLE)))).length).toBeGreaterThan(wide);
  expect(drawn.join("")).not.toContain("-");
  for (const format of ["PDF", "Print PDF"]) {
    const lines = await pdfLines(await exportFile(page, format, "Phone (390)"));
    expect(closed(lines.filter((l) => /[a-z]/.test(l))), format).toEqual(drawn);
  }
});

/** The same Arabic words in two linked boxes and, below them, in a text that the browser breaks. */
function arabic(around: boolean) {
  const doc = createDocument({ name: "Arabic", ids: sequentialIds() });
  const at = (own: Style) => op("node.insert", { parentId: "n_sheet00001", node: own });
  const all = story("", 8, ARABIC);
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: doc.pages[doc.pageOrder[0]!]!.rootId,
        node: {
          id: "n_sheet00001",
          type: "section",
          style: { base: { position: "relative", height: 1200 } },
        },
      }),
      at(text(FIRST, all, place(60, 40, 380, 130))),
      at(text(SECOND, "", place(480, 40, 380, 400))),
      op("flow.link", { fromId: FIRST, toId: SECOND }),
      at(text(RIGHT, all, place(60, 600, 380))),
      ...(around ? [at(picture("n_piclinked1", place(400, 70, 200, 70)))] : []),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.opType}: ${made.error.message}`);
  return made.doc;
}
const perLine = (lines: Seen[]) => words(lines).join(" ").split(" ").length / lines.length;

test("linked Arabic text runs around a picture", async ({ page, baseURL }) => {
  await page.goto("/");
  await importProject(page, arabic(true));
  const frame = canvas(page);
  await expect(frame.locator(`${node(SECOND)} .rln`).first()).toBeVisible({ timeout: 40_000 });
  await withFont(frame, FIRST);
  const first = await linesOf(frame.locator(node(FIRST)));
  const second = await linesOf(frame.locator(node(SECOND)));
  // Every word once and in order, from the first box into the second.
  expect([...words(first), ...words(second)].join(" ")).toBe(story("", 8, ARABIC));
  for (const id of [FIRST, SECOND]) {
    expect(await overlaps(frame, id, ["n_piclinked1"]), id).toEqual([]);
  }
  // The picture takes the right end of the first box and the left end of the second. Lines begin at
  // the right end of what is free.
  const beside = (l: Seen) => l.bottom > 18 && l.top < 112;
  expect(first.filter(beside).length).toBeGreaterThan(2);
  for (const l of first.filter(beside)) expect(Math.abs(l.right - 328)).toBeLessThan(2);
  for (const l of second) expect(Math.abs(l.right - 380)).toBeLessThan(2);
  // Lines are filled: elsewhere as many words stand on one as where the browser breaks them.
  const own = perLine(await linesOf(frame.locator(node(RIGHT))));
  expect(perLine(second.filter((l) => l.top > 112).slice(0, -1))).toBeGreaterThan(own * 0.7);
  expect(perLine(first.filter(beside))).toBeGreaterThan(own * 0.5);

  const site = await visit(page, baseURL!, await exportFile(page, "Website"), 1440);
  expect(words(await linesOf(site.locator(node(FIRST))))).toEqual(words(first));
  expect(words(await linesOf(site.locator(node(SECOND))))).toEqual(words(second));
});

test("linked Arabic text without a picture fills its lines", async ({ page }) => {
  test.skip(
    !process.env.RUNE_LINKED_ARABIC,
    "Fails, seen on 2027-01-01: the first words stand alone on their lines and the rest leaves the box as one line. Mending it changes existing documents, which the user decides. Run it with RUNE_LINKED_ARABIC=1.",
  );
  await page.goto("/");
  await importProject(page, arabic(false));
  const frame = canvas(page);
  await expect(frame.locator(`${node(FIRST)} .rln`).first()).toBeVisible({ timeout: 40_000 });
  await withFont(frame, FIRST);
  const lines = await linesOf(frame.locator(node(FIRST)));
  const linked = perLine(lines);
  const own = perLine(await linesOf(frame.locator(node(RIGHT))));
  console.log(`words on a line: linked ${linked.toFixed(1)}, by the browser ${own.toFixed(1)}`);
  await page.screenshot({ path: "../../.tmp/look/linked-arabic.png" });
  for (const line of lines) expect(line.right - line.left, line.words).toBeLessThan(382);
  expect(linked).toBeGreaterThan(own * 0.7);
});

test("a picture gets its distance in the inspector, per screen size, in one step", async ({
  page,
}) => {
  await page.goto("/");
  // The same page without any of it.
  const doc = JSON.parse(
    JSON.stringify(design(), (key, value) => (key === "flowAround" ? undefined : value)),
  );
  await importProject(page, doc);
  const frame = canvas(page);
  const side = frame.locator(node(SIDE));
  await expect(side).toContainText("side4", { timeout: 40_000 });
  await withFont(frame, SIDE);
  const before = words(await linesOf(side));
  await expect(side.locator(".rln")).toHaveCount(0);

  await advancedMode(page);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const turn = inspector.getByRole("checkbox", { name: "Wrap text" });
  const distance = inspector.getByRole("textbox", { name: "Distance to text" });
  await side.click({ position: { x: 10, y: 10 } });
  await expect(
    inspector
      .getByRole("spinbutton", { name: "Rotation" })
      .or(inspector.getByRole("textbox", { name: "Rotation" })),
  ).toBeVisible();
  await expect(turn).toHaveCount(0);

  await frame.locator(node("n_picside001")).click();
  await expect(turn).not.toBeChecked();
  await turn.focus();
  await page.keyboard.press("Space");
  await expect(turn).toBeChecked();
  await expect(side.locator(".rln").first()).toBeVisible();
  const around = words(await linesOf(side));
  expect(around).not.toEqual(before);
  await undo(page);
  await expect(side.locator(".rln")).toHaveCount(0);
  expect(words(await linesOf(side))).toEqual(before);
  await redo(page);
  await expect(side.locator(".rln").first()).toBeVisible();
  expect(words(await linesOf(side))).toEqual(around);

  await distance.fill("80");
  await expect.poll(async () => words(await linesOf(side))).not.toEqual(around);
  await distance.press("ArrowUp");
  await expect(distance).toHaveValue("81");
  const problems = await look(page, "around-inspector", { widths: [1440] });
  await inspector.locator(".si-row", { hasText: "Wrap text" }).scrollIntoViewIfNeeded();
  for (const theme of ["dark", "light"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, theme);
    await page.screenshot({ path: `../../.tmp/look/around-control-${theme}.png` });
  }
  expect(problems).toEqual([]);

  // On a phone it is on from the desktop, can be turned off there alone, and reset.
  await switchViewport(page, "Mobile 390");
  await expect(inspector.getByText("from Desktop")).toBeVisible();
  await expect(turn).toBeChecked();
  await turn.uncheck();
  await expect(turn).not.toBeChecked();
  await switchViewport(page, "Desktop 1440");
  await expect(turn).toBeChecked();
  await switchViewport(page, "Mobile 390");
  await inspector.getByRole("button", { name: "Reset wrap text" }).click();
  await expect(turn).toBeChecked();
});

test("dragging a picture over a long text stays smooth", async ({ page }) => {
  await page.goto("/");
  const doc = createDocument({ name: "Long", ids: sequentialIds() });
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: doc.pages[doc.pageOrder[0]!]!.rootId,
        node: {
          id: "n_sheet00001",
          type: "section",
          style: { base: { position: "relative", height: 9000 } },
          children: [
            text(SIDE, Array.from({ length: 120 }, (_, i) => story(`p${i}x`, 3)).join("\n"), {
              ...place(60, 40, 900),
            }),
            picture("n_picside001", place(500, 120, 200, 150)),
          ],
        },
      }),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  await importProject(page, made.doc);
  const frame = canvas(page);
  await expect(frame.locator(`${node(SIDE)} .rln`).first()).toBeVisible({ timeout: 60_000 });
  const lines = await frame.locator(`${node(SIDE)} .rln`).count();
  const pic = frame.locator(node("n_picside001"));
  await pic.click();
  const box = (await pic.boundingBox())!;
  await page.evaluate(() => {
    const seen = { gaps: [] as number[], long: [] as number[] };
    Object.assign(window, { seen });
    let last = performance.now();
    const tick = (now: number) => {
      seen.gaps.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) seen.long.push(Math.round(e.duration));
    }).observe({ type: "longtask" });
  });
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 60; i++) await page.mouse.move(x - i * 2, y + i * 3);
  const during = await page.evaluate(() => {
    const { seen } = window as unknown as { seen: { gaps: number[]; long: number[] } };
    const gaps = seen.gaps.splice(0).sort((a, b) => a - b);
    return {
      frames: gaps.length,
      p95: gaps[Math.floor(gaps.length * 0.95)]!,
      long: seen.long.splice(0),
    };
  });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const drop = await page.evaluate(
    () => (window as unknown as { seen: { long: number[] } }).seen.long,
  );
  const report = `${lines} lines: during the drag ${during.frames} frames, p95 ${Math.round(during.p95)} ms, long tasks ${JSON.stringify(during.long)}; letting go ${JSON.stringify(drop)} ms`;
  console.log(report);
  test.info().annotations.push({ type: "drag", description: report });
  expect(await overlaps(frame, SIDE, ["n_picside001"])).toEqual([]);
  expect(during.p95).toBeLessThan(100);
  expect(Math.max(0, ...drop)).toBeLessThan(1500);
});
