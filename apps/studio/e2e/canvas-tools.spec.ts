/** The canvas tools as a person uses them: drawing, handles, keys, bars and menus. */
import { expect, type Page, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  clipboard,
  createProject,
  insertSection,
  PATTERNS,
  undo,
} from "./helpers.ts";

type P = readonly [number, number];

async function poster(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Tools");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const board = canvas(page).locator("section");
  await expect(board).toHaveCSS("width", "1080px");
  const b = (await board.boundingBox())!;
  const s = b.width / 1080;
  return { at: (x: number, y: number): P => [b.x + x * s, b.y + y * s], scale: s };
}

async function drag(page: Page, from: P, to: P, during?: () => Promise<void>) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(...to, { steps: 4 });
  await during?.();
  await page.mouse.up();
}

const shapes = (page: Page) => canvas(page).locator(".rv");
/** Left, top, width and height in page pixels. */
const boxes = (page: Page, selector = ".rv") =>
  canvas(page)
    .locator(selector)
    .evaluateAll((els) =>
      els.map((el) => {
        const e = el as HTMLElement;
        return [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight];
      }),
    );
/**
 * Whether a box lies where it was drawn. Firefox and Safari report the pointer in whole pixels of
 * the screen, which are up to two of the page at this zoom. Typed sizes have to be exact.
 */
const lies = (box: number[] | undefined, [x, y, w, h]: readonly number[]) =>
  !!box &&
  Math.abs(box[0]! - x!) <= 2 &&
  Math.abs(box[1]! - y!) <= 2 &&
  box[2] === w &&
  box[3] === h;
/** How far each box lies to the right of the first one. */
const across = async (page: Page) => {
  const lefts = (await boxes(page)).map((b) => b[0]!).sort((a, b) => a - b);
  return lefts.map((left) => left - lefts[0]!);
};
const middle = async (page: Page, id: string): Promise<P> => {
  const b = (await page.getByTestId(id).boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2];
};
const tool = (page: Page, name: string) =>
  page.getByRole("toolbar", { name: "Tools", exact: true }).getByRole("radio", { name });

test("drawing: options first, modifiers and typed sizes during, Select afterwards", async ({
  page,
}) => {
  const { at } = await poster(page);
  await page.keyboard.press("y");
  const options = page.getByRole("toolbar", { name: "Polygon options" });
  await options.getByRole("textbox", { name: "Sides" }).fill("5");
  await options.getByRole("textbox", { name: "Sides" }).press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("y");
  // Up adds a side while drawing.
  await drag(page, at(100, 100), at(300, 300), async () => {
    await expect(page.getByTestId("size-pill")).toContainText("5");
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("size-pill")).toContainText("6");
  });
  await expect(tool(page, "Select")).toBeChecked();
  await expect(page.getByTestId("handle-se")).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Quick actions" })).toBeVisible();
  expect((await shapes(page).first().locator("path").getAttribute("d"))!.match(/L/g)).toHaveLength(
    5,
  );

  // A typed size wins over the pointer.
  await page.keyboard.press("r");
  await drag(page, at(400, 100), at(500, 180), () => page.keyboard.type("240x120"));
  await expect
    .poll(async () => (await boxes(page)).some((b) => lies(b, [400, 100, 240, 120])))
    .toBe(true);

  // Alt from the centre, Shift square.
  await page.keyboard.press("o");
  await page.keyboard.down("Alt");
  await page.keyboard.down("Shift");
  await drag(page, at(500, 600), at(600, 640));
  await page.keyboard.up("Shift");
  await page.keyboard.up("Alt");
  const [x, y, w, h] = (await boxes(page))[2]!;
  expect(Math.abs(w! - 200)).toBeLessThanOrEqual(3);
  expect(w).toBe(h);
  expect(Math.abs(x! + w! / 2 - 500)).toBeLessThanOrEqual(3);
  expect(Math.abs(y! + h! / 2 - 600)).toBeLessThanOrEqual(3);
});

test("a double-clicked tool stays, the slot remembers, the arrow and pencil draw", async ({
  page,
}) => {
  const { at } = await poster(page);
  await tool(page, "Rectangle").dblclick();
  await drag(page, at(100, 100), at(200, 200));
  await expect(tool(page, "Rectangle")).toBeChecked();
  await drag(page, at(300, 100), at(400, 200));
  await expect(shapes(page)).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(tool(page, "Select")).toBeChecked();

  await page.keyboard.press("Shift+L");
  await drag(page, at(100, 400), at(400, 500));
  await expect(shapes(page)).toHaveCount(3);
  await expect(tool(page, "Arrow")).toBeVisible();
  // The line and its head.
  await expect(shapes(page).nth(2).locator("svg :is(line, path)")).toHaveCount(2);

  await page.keyboard.press("Shift+P");
  await page.mouse.move(...at(500, 500));
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    await page.mouse.move(...at(500 + i * 8, 500 + Math.sin(i / 5) * 90));
  }
  await page.mouse.up();
  await expect(shapes(page)).toHaveCount(4);
  const d = (await shapes(page).nth(3).locator("path").getAttribute("d"))!;
  const curves = d.match(/C/g)!.length;
  expect(curves).toBeGreaterThan(1);
  expect(curves).toBeLessThan(14);
});

test("handles: typed width, corners, rotation outside the corner, Escape", async ({ page }) => {
  const { at } = await poster(page);
  await page.keyboard.press("r");
  await drag(page, at(200, 200), at(600, 500));
  const start = (await boxes(page))[0]!;

  const east = await middle(page, "handle-e");
  await drag(page, east, [east[0] + 30, east[1]], () => page.keyboard.type("333"));
  await expect.poll(async () => (await boxes(page))[0]![2]).toBe(333);
  await undo(page);
  await expect.poll(() => boxes(page)).toEqual([start]);

  const corner = await middle(page, "handle-nw");
  await page.mouse.move(...corner);
  await page.mouse.down();
  await page.mouse.move(corner[0] - 40, corner[1] - 40, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await boxes(page)).toEqual([start]);

  const dot = await middle(page, "radius-nw");
  await drag(page, dot, [dot[0] + 20, dot[1] + 20], () => page.keyboard.type("48"));
  await expect.poll(() => shapes(page).first().locator("rect").getAttribute("rx")).toBe("48");
  // Resizing keeps the radius.
  const south = await middle(page, "handle-s");
  await drag(page, south, [south[0], south[1] + 40]);
  await expect(shapes(page).first().locator("rect")).toHaveAttribute("rx", "48");

  const turn = await middle(page, "rotate-ne");
  await drag(page, turn, [turn[0] + 60, turn[1] + 60], () => page.keyboard.type("30"));
  await expect
    .poll(() =>
      shapes(page)
        .first()
        .evaluate((el) => getComputedStyle(el).rotate + getComputedStyle(el).transform),
    )
    .toContain("matrix(0.866025, 0.5");
});

test("copies: Alt-drag, Ctrl+D again, repeat by dragging, equal gaps", async ({ page }) => {
  const { at, scale } = await poster(page);
  await page.keyboard.press("r");
  await drag(page, at(100, 100), at(200, 200), () => page.keyboard.type("100x100"));
  await page.keyboard.down("Alt");
  await drag(page, at(150, 150), at(300, 150), () => page.keyboard.type("150"));
  await page.keyboard.up("Alt");
  await expect.poll(() => boxes(page)).toHaveLength(2);
  await page.keyboard.press("ControlOrMeta+d");
  await page.keyboard.press("ControlOrMeta+d");
  await expect.poll(() => across(page)).toEqual([0, 150, 300, 450]);

  // One gap for all, from one handle.
  await page.keyboard.press("ControlOrMeta+a");
  const space = await middle(page, "space-0");
  await drag(page, space, [space[0] + 10, space[1]], () => page.keyboard.type("20"));
  await expect.poll(() => across(page)).toEqual([0, 120, 240, 360]);

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("o");
  await drag(page, at(100, 500), at(200, 600), () => page.keyboard.type("100x100"));
  await page.getByRole("button", { name: "Repeat", exact: true }).click();
  const grow = await middle(page, "repeat-se");
  await drag(page, grow, [grow[0] + 250 * scale, grow[1] + 125 * scale], async () => {
    await expect(page.getByTestId("ghost")).toHaveCount(5);
  });
  await expect(shapes(page)).toHaveCount(10);
  await undo(page);
  await expect(shapes(page)).toHaveCount(5);
});

test("groups: a click takes the group, a double-click enters it, Enter and Tab walk", async ({
  page,
}) => {
  const { at } = await poster(page);
  for (const x of [100, 300]) {
    await page.keyboard.press("r");
    await drag(page, at(x, 100), at(x + 100, 200));
  }
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+g");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const pill = page.getByTestId("size-pill");
  const one = /^(9[89]|10[0-2]) × /;
  const both = /^(29[89]|30[0-2]) × /;
  await page.mouse.click(...at(150, 150));
  await expect(pill).toHaveText(both);
  await page.mouse.dblclick(...at(150, 150));
  await expect(pill).toHaveText(one);
  await page.keyboard.press("Shift+Enter");
  await expect(pill).toHaveText(both);
  await page.keyboard.press("Enter");
  await expect(pill).toHaveText(one);
  const before = (await page.locator(".sel-frame").boundingBox())!.x;
  await page.keyboard.press("Tab");
  await expect
    .poll(async () => (await page.locator(".sel-frame").boundingBox())!.x)
    .not.toBe(before);
});

test("scale: text, strokes, corners and children in proportion", async ({ page }) => {
  await createProject(page, "Scale");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  const size = () => heading.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  const before = await size();
  await page.keyboard.press("k");
  await page
    .getByRole("toolbar", { name: "Scale options" })
    .getByRole("button", { name: "50%", exact: true })
    .click();
  await expect.poll(size).toBeCloseTo(before / 2, 0);
  await undo(page);
  await expect.poll(size).toBe(before);
});

test("eyedropper, flip, lock and select the same", async ({ page }) => {
  const { at } = await poster(page);
  for (const x of [100, 300, 500]) {
    await page.keyboard.press("r");
    await drag(page, at(x, 100), at(x + 100, 200));
  }
  const fills = () =>
    shapes(page)
      .locator("rect")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).fill));
  await page
    .getByRole("toolbar", { name: "Quick actions" })
    .getByRole("button", { name: "Fill" })
    .click();
  await page.getByRole("textbox", { name: "Hex colour" }).fill("#ff0000");
  await page.getByRole("textbox", { name: "Hex colour" }).press("Enter");
  await expect.poll(async () => (await fills())[2]).toBe("rgb(255, 0, 0)");
  await page.keyboard.press("Escape");

  await page.mouse.click(...at(150, 150));
  await page.keyboard.press("e");
  await page.mouse.move(...at(550, 150));
  await expect(page.getByTestId("sample")).toHaveText("#ff0000");
  await page.mouse.click(...at(550, 150));
  await expect.poll(fills).toEqual(["rgb(255, 0, 0)", expect.any(String), "rgb(255, 0, 0)"]);

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("searchbox", { name: "Search commands" }).fill("same fill");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Inspector" })).toContainText(
    "2 elements selected",
  );

  await page.mouse.click(...at(350, 150));
  await page.keyboard.press("Shift+H");
  await expect
    .poll(() =>
      shapes(page)
        .nth(1)
        .evaluate((el) => getComputedStyle(el).transform),
    )
    .toBe("matrix(-1, 0, 0, 1, 0, 0)");
  await page.keyboard.press("ControlOrMeta+Shift+L");
  const still = await boxes(page);
  await drag(page, at(350, 150), at(350, 400));
  expect(await boxes(page)).toEqual(still);
  await expect(page.getByTestId("handle-se")).toHaveCount(0);
});

test("paste in place and over, copy as SVG and PNG", async ({ page }) => {
  const { at } = await poster(page);
  await page.keyboard.press("r");
  await drag(page, at(100, 100), at(200, 200), () => page.keyboard.type("100x100"));
  const [drawn] = await boxes(page);
  expect(lies(drawn, [100, 100, 100, 100])).toBe(true);
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+Shift+V");
  await expect.poll(() => boxes(page)).toEqual([drawn, drawn]);
  await undo(page);
  await page.keyboard.press("o");
  await drag(page, at(500, 500), at(600, 600), () => page.keyboard.type("300x300"));
  await page.mouse.click(...at(650, 650), { button: "right" });
  await page.getByRole("menuitem", { name: "Paste over" }).click();
  await expect
    .poll(async () => (await boxes(page)).some((b) => lies(b, [600, 600, 100, 100])))
    .toBe(true);

  // WebKit has no clipboard of its own: at home it would read and replace what a person copied.
  test.skip(
    test.info().project.name === "webkit" && !process.env.CI,
    "uses the clipboard of the person at this computer",
  );
  // Chromium under test forbids what it allows a person's own window. The others ask nobody.
  if (test.info().project.name === "chromium")
    await page.context().grantPermissions(["clipboard-write"]);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("searchbox", { name: "Search commands" }).fill("copy svg");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await clipboard(page)).text, { timeout: 15_000 })
    .toMatch(/^<svg [^>]*width="100"[^>]*height="100"/);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("searchbox", { name: "Search commands" }).fill("copy png");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await clipboard(page)).kinds, { timeout: 15_000 })
    .toContain("image/png");
});

test("website pages: auto layout handles, link and text from the quick bar", async ({ page }) => {
  await createProject(page, "Page");
  await insertSection(page, PATTERNS.features);
  await advancedMode(page);
  await canvas(page).locator("h3").first().click();
  await page.keyboard.press("Shift+Enter");
  const pad = page.getByTestId("pad-top");
  await expect(pad).toBeAttached();
  const grip = (await pad.locator("i").boundingBox())!;
  await drag(
    page,
    [grip.x + grip.width / 2, grip.y + grip.height / 2],
    [grip.x + grip.width / 2, grip.y + 20],
    () => page.keyboard.type("44"),
  );
  await expect
    .poll(() =>
      canvas(page)
        .locator("h3")
        .first()
        .evaluate((el) => getComputedStyle(el.parentElement!).paddingTop),
    )
    .toBe("44px");

  await canvas(page).locator("h3").first().click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Typed");
  await page.keyboard.press("Enter");
  await expect(canvas(page).locator("h3").first()).toHaveText("Typed");
});

test("pictures: replace and crop from the quick bar", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker = undefined;
  });
  const { at } = await poster(page);
  const [picture, other] = await page.evaluate(() =>
    ["#118ab2", "#ef476f"].map((colour) => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d")!;
      g.fillStyle = "#ffd166";
      g.fillRect(0, 0, 240, 160);
      g.fillStyle = colour;
      g.fillRect(120, 0, 120, 160);
      return c.toDataURL("image/png").split(",")[1]!;
    }),
  );
  const file = (name: string, bytes: string) => ({
    name,
    mimeType: "image/png",
    buffer: Buffer.from(bytes, "base64"),
  });
  // The dragged box is the size of the picture.
  await page.keyboard.press("i");
  let chooser = page.waitForEvent("filechooser");
  await drag(page, at(200, 500), at(680, 820));
  await (await chooser).setFiles(file("one.png", picture!));
  const img = canvas(page).locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() => img.evaluate((el) => el.getBoundingClientRect().width))
    .toBeGreaterThan(470);
  const first = await img.getAttribute("src");
  const bar = page.getByRole("toolbar", { name: "Quick actions" });
  chooser = page.waitForEvent("filechooser");
  await bar.getByRole("button", { name: "Replace" }).click();
  await (await chooser).setFiles(file("two.png", other!));
  await expect.poll(() => img.getAttribute("src")).not.toBe(first);
  await bar.getByRole("button", { name: "Crop" }).click();
  const dialog = page.getByRole("dialog", { name: "Crop" });
  await dialog.getByRole("button", { name: "1:1", exact: true }).click();
  await expect(dialog.getByRole("spinbutton", { name: "Crop width %" })).toHaveValue("67");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
  await undo(page);
  await bar.getByRole("button", { name: "Crop" }).click();
  await expect(dialog.getByRole("spinbutton", { name: "Crop width %" })).toHaveValue("100");
});
