/** Technical drawing, used by hand: typed values, snapping, dimensions, outputs, DXF there and back. */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { unzipSync, unzlibSync } from "fflate";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, undo, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 90_000 });
const SHOTS = "../../.tmp/drafting";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
    (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker = undefined;
  });
});

/** The menu over the assets; the inspector has a heading of the same name. */
const drawings = (page: Page) =>
  page.getByRole("tabpanel", { name: "Assets" }).getByRole("button", {
    name: "Technical drawing",
    exact: true,
  });
async function open(page: Page, scheme: "dark" | "light" = "dark") {
  await page.emulateMedia({ colorScheme: scheme });
  await createProject(page, "Plans");
  await page.getByRole("tab", { name: "Assets" }).click();
  await drawings(page).click();
  await page.getByRole("menuitem", { name: "New technical drawing" }).click();
  return tools(page);
}
function tools(page: Page) {
  const editor = page.getByTestId("drafting-editor");
  const surface = editor.getByRole("application");
  const screen = async (x: number, y: number): Promise<[number, number]> => {
    await expect(surface).toHaveAttribute("data-view", /./);
    const box = await surface.boundingBox();
    const [ax, ay, zoom] = ((await surface.getAttribute("data-view")) ?? "").split(" ").map(Number);
    if (!box || zoom === undefined) throw new Error("no stage");
    return [
      box.x + box.width / 2 + (x - (ax as number)) * zoom,
      box.y + box.height / 2 - (y - (ay as number)) * zoom,
    ];
  };
  const click = async (x: number, y: number) => {
    const [sx, sy] = await screen(x, y);
    await page.mouse.move(sx, sy);
    await page.mouse.click(sx, sy);
  };
  return {
    editor,
    surface,
    screen,
    click,
    tool: (name: string) => editor.getByRole("radio", { name, exact: true }).click(),
    field: (name: string) =>
      editor.getByRole("group", { name: "Values" }).getByLabel(name, { exact: true }),
    /** A rectangle of 200 × 100 from 0, 0 by typing alone. */
    async plate() {
      await this.tool("Rectangle");
      await this.field("X").fill("0");
      await this.field("Y").fill("0");
      await this.field("Y").press("Enter");
      await page.keyboard.type("100+100");
      await this.field("Height").fill("10cm");
      await this.field("Height").press("Enter");
      await editor.getByRole("button", { name: "Show all" }).click();
    },
  };
}
test("draws by typing, snaps, measures and follows", async ({ page }) => {
  const t = await open(page);
  await t.plate();
  // Two clicks near the lower side: the dimension takes the whole side.
  await t.tool("Dimension");
  await t.click(60, 0);
  await t.click(100, -15);
  await t.tool("Select");
  await t.click(100, 100);
  const side = t.editor.getByRole("complementary", { name: "Drawing settings" });
  await expect(side.getByRole("textbox", { name: "Width", exact: true })).toHaveValue("200");
  await expect(side.getByText("200 cm²")).toBeVisible();
  await side.getByRole("textbox", { name: "Width", exact: true }).fill("30cm");
  await page.keyboard.press("Tab");
  await expect(side.getByText("300 cm²")).toBeVisible();
  // The dimension was not touched and says the new width.
  await t.editor.getByRole("button", { name: "Show all" }).click();
  await t.click(150, -15);
  await expect(side.getByRole("textbox", { name: "Words in place of the value" })).toHaveAttribute(
    "placeholder",
    "300",
  );
  await undo(page);
  await expect(side.getByRole("textbox", { name: "Words in place of the value" })).toHaveAttribute(
    "placeholder",
    "200",
  );
});

test("trims, rounds, offsets and hatches", async ({ page }) => {
  const t = await open(page);
  await t.plate();
  const side = t.editor.getByRole("complementary", { name: "Drawing settings" });
  await t.tool("Round");
  await t.field("Radius").fill("20");
  await t.click(150, 0);
  await t.click(200, 50);
  await t.tool("Offset");
  await t.field("Distance").fill("10");
  await t.click(100, 100);
  await t.click(100, 60);
  await t.tool("Line");
  await t.click(50, -20);
  await t.click(50, 120);
  await page.keyboard.press("Escape");
  await t.tool("Trim");
  await t.click(50, -12);
  await t.tool("Hatch");
  await t.click(20, 50);
  await t.tool("Select");
  await page.keyboard.press("Control+a");
  await expect(side.getByRole("region", { name: "4 selected" })).toBeVisible();
  await page.keyboard.press("Escape");
  // The line now ends on the plate: 120 long instead of 140.
  await t.click(50, 110);
  await expect(side.getByRole("textbox", { name: "Length", exact: true })).toHaveValue("120");
});

test("works by keyboard alone and shows why something is refused", async ({ page }) => {
  const t = await open(page);
  await t.surface.focus();
  await page.keyboard.press("l");
  await page.keyboard.type("0");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect(t.surface).toBeFocused();
  await page.keyboard.type("2ft 3in");
  await page.keyboard.press("Tab");
  await page.keyboard.type("90");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  await page.keyboard.press("]");
  const side = t.editor.getByRole("complementary", { name: "Drawing settings" });
  await expect(side.getByRole("textbox", { name: "Length", exact: true })).toHaveValue("685.8");
  await expect(side.getByRole("textbox", { name: "Angle", exact: true })).toHaveValue("90");
  await t.tool("Hatch");
  const box = await t.surface.boundingBox();
  await page.mouse.click((box?.x ?? 0) + 40, (box?.y ?? 0) + 40);
  await expect(t.editor.getByRole("alert")).toContainText("not closed");
});

test("stands on the page at true scale, survives reload, copy and every output", async ({
  page,
}) => {
  const t = await open(page);
  await t.plate();
  await t.editor.getByRole("button", { name: "Done" }).click();
  const drawing = canvas(page).locator("svg").first();
  await expect(drawing).toBeVisible();
  const inspector = page.getByRole("region", { name: "Technical drawing" });
  await expect(inspector.getByText("Shown at")).toHaveCount(0);
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(canvas(page).locator("svg")).toHaveCount(2);
  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).locator("svg path").first()).toBeVisible();
  await expect(canvas(page).locator("svg")).toHaveCount(2);
  await canvas(page).locator("svg").first().dblclick();
  await expect(t.editor).toBeVisible();
  await t.editor.getByRole("button", { name: "More" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export DXF" }).click();
  const path = await (await download).path();
  const text = await readFile(path, "utf8");
  expect(text).toContain("AC1018");

  // Opened again it is the same plate.
  await t.editor.getByRole("button", { name: "Done" }).click();
  await page.getByRole("tab", { name: "Assets" }).click();
  await drawings(page).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Open DXF" }).click();
  await (await chooser).setFiles({
    name: "plate.dxf",
    mimeType: "image/vnd.dxf",
    buffer: Buffer.from(text),
  });
  const dialog = page.getByRole("dialog", { name: "plate.dxf" });
  await expect(dialog.getByText("200 mm × 100 mm")).toBeVisible();
  await dialog.getByRole("button", { name: "Open" }).click();
  await expect(t.editor).toBeVisible();
});

for (const scheme of ["dark", "light"] as const) {
  for (const width of [1440, 1024]) {
    test(`looks right, ${scheme}, ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 860 });
      const t = await open(page, scheme);
      await t.plate();
      await t.tool("Circle");
      await t.click(60, 50);
      await page.keyboard.type("25");
      await page.keyboard.press("Enter");
      await t.tool("Hatch");
      await t.click(150, 50);
      await t.tool("Dimension");
      await t.click(100, 0);
      await t.click(100, -18);
      await t.click(85, 50);
      await t.click(110, 80);
      await t.tool("Line");
      await t.click(20, 80);
      const [x, y] = await t.screen(199, 99);
      await page.mouse.move(x, y);
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${SHOTS}/${scheme}-${width}-draw.png` });
      await page.keyboard.press("Escape");
      await t.tool("Select");
      await t.click(200, 70);
      await page.screenshot({ path: `${SHOTS}/${scheme}-${width}-select.png` });
      await t.editor.getByRole("button", { name: "Done" }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/${scheme}-${width}-page.png` });
    });
  }
}

test("is 100 mm wide in a picture, an SVG, a PDF and a website", async ({ page }) => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..").replaceAll("\\", "/");
  await page.goto("/");
  const out = await page.evaluate(async (root) => {
    const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
    const { createDocument } = await load("packages/document/src/index.ts");
    const { blankDrafting } = await load("packages/drafting/src/index.ts");
    const { createEditorStore } = await load("apps/studio/src/store/editor-store.ts");
    const { placeDrafting } = await load("apps/studio/src/editor/drafting/make.ts");
    const formats = await load("apps/studio/src/editor/export/formats.ts");
    // A page of a fixed size: the only kind that can become an SVG.
    const plan = createDocument({ name: "Plan" });
    plan.pages[plan.pageOrder[0]].artboard = { width: 800, height: 600 };
    const store = createEditorStore({
      doc: plan,
      save: async () => {},
      mode: "advanced",
    });
    // A square metre at 1:10, filled with red.
    const blank = blankDrafting();
    const layer = "l_outline";
    const red = blank.layers.map((l: { id: string }) =>
      l.id === layer ? { ...l, color: "#ff0000" } : l,
    );
    const points = [
      [0, 0],
      [1000, 0],
      [1000, 1000],
      [0, 1000],
    ];
    placeDrafting(store, "Plan", {
      ...blank,
      scale: 10,
      layers: red,
      entities: {
        e_square: { id: "e_square", layer, type: "polyline", closed: true, points },
        e_filled: {
          id: "e_filled",
          layer,
          type: "hatch",
          of: ["e_square"],
          pattern: "solid",
          spacing: 2,
          angle: 0,
        },
      },
    });
    // There is no window here to place it in the middle of.
    const drawn = Object.values(
      store.getState().doc.nodes as Record<string, { id: string; type: string }>,
    );
    const moved = store.getState().dispatch(
      [
        {
          type: "node.updateStyle",
          params: {
            nodeId: drawn.find((n) => n.type === "vector")?.id,
            target: "base",
            set: { left: 40, top: 40 },
          },
        },
      ],
      { label: "Move" },
    );
    if (!moved.ok) throw new Error(moved.error.message);
    const { doc } = store.getState();
    const pageId = doc.pageOrder[0];
    const base = { ...formats.defaultSettings(doc, pageId), pageIds: [pageId], scales: [1] };
    const run = async (format: string) => {
      const made = await formats.buildExport(doc, { ...base, format }, { selection: [] });
      return { blob: made.blob as Blob, warnings: made.warnings as string[] };
    };
    const bytes = async (blob: Blob) => [...new Uint8Array(await blob.arrayBuffer())];
    const png = await run("png");
    const image = await createImageBitmap(png.blob);
    const c = new OffscreenCanvas(image.width, image.height);
    const ctx = c.getContext("2d") as OffscreenCanvasRenderingContext2D;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    let [low, high, count] = [Infinity, -Infinity, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [r = 0, g = 0, b = 0] = [data[i], data[i + 1], data[i + 2]];
      if (r < 200 || g > 60 || b > 60) continue;
      const x = (i / 4) % image.width;
      low = Math.min(low, x);
      high = Math.max(high, x);
      count++;
    }
    const [svg, pdf, site] = [await run("svg"), await run("pdf"), await run("website")];
    return {
      width: high - low + 1,
      count,
      size: image.width * image.height,
      svg: await svg.blob.text(),
      pdf: await bytes(pdf.blob),
      site: await bytes(site.blob),
      warnings: [png, svg, pdf, site].flatMap((r) => r.warnings),
    };
  }, root);
  expect(out.warnings).toEqual([]);
  // 100 mm of paper are 377.95 pixels; the outline adds half its width on either side.
  const side = (100 * 96) / 25.4;
  expect(Math.abs(out.width - side)).toBeLessThan(4);
  expect(out.count).toBeGreaterThan(side * side * 0.98);
  const wide = /377\.9\d*/;
  expect(out.svg.toLowerCase()).toContain("#ff0000");
  expect(out.svg).toMatch(wide);
  const files = unzipSync(Uint8Array.from(out.site));
  const html = Object.keys(files).find((f) => f.endsWith("index.html")) as string;
  expect(new TextDecoder().decode(files[html])).toMatch(wide);
  const pdf = Buffer.from(out.pdf);
  const raw = pdf.toString("latin1");
  // Pages are kept as a picture, or drawn with lines and areas where the print export is there.
  const picture = /\/Filter \/DCTDecode[^>]*>>\s*stream\r?\n/.exec(raw);
  if (!picture) {
    const drawn = [...raw.matchAll(/FlateDecode \/Length (\d+) >>\nstream\n/g)].map((m) => {
      const from = m.index + m[0].length;
      return Buffer.from(unzlibSync(pdf.subarray(from, from + Number(m[1])))).toString("latin1");
    });
    expect(drawn.join("\n")).toMatch(/\b1 0 0 (rg|scn?)\b/);
    return;
  }
  const from = picture.index + picture[0].length;
  const jpeg = pdf.subarray(from, raw.indexOf("endstream", from)).toString("base64");
  const share = await page.evaluate(async (data) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/jpeg;base64,${data}`)).blob(),
    );
    const c = new OffscreenCanvas(image.width, image.height);
    const ctx = c.getContext("2d") as OffscreenCanvasRenderingContext2D;
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, image.width, image.height).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i] ?? 0) > 200 && (d[i + 1] ?? 0) < 60 && (d[i + 2] ?? 0) < 60) red++;
    }
    return red / (image.width * image.height);
  }, jpeg);
  // As large a part of the page as in the PNG.
  expect(Math.abs(share / (out.count / out.size) - 1)).toBeLessThan(0.02);
});
