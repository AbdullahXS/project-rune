import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { commit, createDocument, createId } from "@rune/document";
import { packRune } from "../src/features/rune-file.ts";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo, waitSaved } from "./helpers.ts";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url))).replaceAll("\\", "/");

const disablePickers = () => {
  const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
  w.showSaveFilePicker = undefined;
  w.showOpenFilePicker = undefined;
};

/** A real 240×160 PNG drawn by the browser. */
const png = async (page: import("@playwright/test").Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d")!;
      g.fillStyle = "#3d5afe";
      g.fillRect(0, 0, 240, 160);
      g.fillStyle = "#ffd166";
      g.beginPath();
      g.arc(150, 80, 56, 0, Math.PI * 2);
      g.fill();
      return c.toDataURL("image/png").split(",")[1]!;
    }),
    "base64",
  );

const loaded = (img: import("@playwright/test").Locator) =>
  img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth);

test("an imported image survives reload and a .rune round trip into a clean browser", async ({
  page,
  browser,
}, testInfo) => {
  await page.addInitScript(disablePickers);
  await createProject(page, "Pictures");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "sun.png",
    mimeType: "image/png",
    buffer: await png(page),
  });
  await page.getByRole("button", { name: /^Insert sun/ }).click();

  const frame = canvas(page);
  const img = frame.locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => loaded(img)).toBe(240);

  await img.click();
  await page.getByRole("textbox", { name: "Alt text" }).fill("A sun on blue");
  await expect(img).toHaveAttribute("alt", "A sun on blue");
  // Exact numbers belong to the advanced level.
  await page.getByRole("radio", { name: "Advanced" }).click();
  await img.click();
  await page.getByRole("textbox", { name: "Focal point X" }).fill("20");
  await expect(img).toHaveCSS("object-position", "20% 50%");
  await waitSaved(page);

  await page.reload();
  await expect.poll(() => loaded(img)).toBe(240);
  await page.screenshot({ path: testInfo.outputPath("image.png") });

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .rune" }).click();
  const file = testInfo.outputPath("pictures.rune");
  await (await download).saveAs(file);

  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.addInitScript(disablePickers);
  await fresh.goto("/");
  const open = fresh.waitForEvent("filechooser");
  await fresh.getByRole("button", { name: "More", exact: true }).click();
  await fresh.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await open).setFiles(file);
  const freshImg = canvas(fresh).locator("img");
  await expect.poll(() => loaded(freshImg)).toBe(240);
  await expect(freshImg).toHaveAttribute("alt", "A sun on blue");
  await context.close();
});

test("a picture goes in although its preview arrives during the click", async ({ page }) => {
  await createProject(page, "Quick");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "quick.png",
    mimeType: "image/png",
    buffer: await png(page),
  });
  const tile = page.getByRole("button", { name: /^Insert quick/ });
  await expect(tile.locator("img")).toBeVisible();
  await tile.hover();
  await page.mouse.down();
  // As when the preview takes the place of the symbol: what was pressed is gone.
  await tile.evaluate((el) =>
    el.replaceChildren(...[...el.childNodes].map((c) => c.cloneNode(true))),
  );
  await page.mouse.up();
  await expect(canvas(page).locator("img")).toHaveCount(1);
});

test("an image can be dropped onto the canvas and pasted, each as one undo step", async ({
  page,
}) => {
  await createProject(page, "Drop");
  await insertSection(page, PATTERNS.hero);
  const bytes = [...(await png(page))];
  const frame = canvas(page);
  const send = (kind: "drop" | "paste") =>
    frame.locator("h1").evaluate(
      (el, { bytes, kind }) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], `${kind}.png`, { type: "image/png" }));
        const box = el.getBoundingClientRect();
        const at = { clientX: box.x + 5, clientY: box.y + 5, bubbles: true, cancelable: true };
        if (kind === "drop") {
          el.dispatchEvent(new DragEvent("dragover", { ...at, dataTransfer: data }));
          el.dispatchEvent(new DragEvent("drop", { ...at, dataTransfer: data }));
        } else {
          const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
          // Firefox leaves the data out of a paste that a script makes; a real one has it.
          Object.defineProperty(paste, "clipboardData", { value: data });
          el.dispatchEvent(paste);
        }
      },
      { bytes, kind },
    );
  await send("drop");
  await expect(frame.locator("img")).toHaveCount(1);
  await send("paste");
  await expect(frame.locator("img")).toHaveCount(2);
  await undo(page);
  await expect(frame.locator("img")).toHaveCount(1);
  await undo(page);
  await expect(frame.locator("img")).toHaveCount(0);
});

test("large pictures are in the exported image, in the page and as a background", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.addInitScript(disablePickers);
  await page.goto("/");
  // As large as photographs: WebKit decodes these late, and small ones at once.
  const [photo, back] = await Promise.all(
    [
      [30, 160, 60],
      [40, 60, 200],
    ].map(async (colour) =>
      Buffer.from(
        await page.evaluate(([r, g, b]) => {
          const c = document.createElement("canvas");
          c.width = 1600;
          c.height = 1200;
          const context = c.getContext("2d")!;
          const picture = context.createImageData(1600, 1200);
          for (let i = 0; i < picture.data.length; i += 4) {
            const grain = Math.random() * 30;
            picture.data.set([r! + grain, g! + grain, b! + grain, 255], i);
          }
          context.putImageData(picture, 0, 0);
          return c.toDataURL("image/png").split(",")[1]!;
        }, colour),
        "base64",
      ),
    ),
  );
  const start = createDocument({ name: "Large", kind: "graphic" });
  const pageId = start.pageOrder[0]!;
  const files = new Map<string, Uint8Array>();
  const asset = (name: string, bytes: Buffer) => {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    files.set(sha256, new Uint8Array(bytes));
    const storage = { key: `local/${sha256}`, sha256, mime: "image/png", bytes: bytes.length };
    return {
      id: createId("a"),
      kind: "image",
      name,
      origin: "upload",
      storage: { ...storage, width: 1600, height: 1200 },
    };
  };
  const [a, b] = [asset("Photo", photo!), asset("Background", back!)];
  const half = (left: number, more: object) => ({
    base: { position: "absolute", left, top: 0, width: 400, height: 600, ...more },
  });
  const made = commit(
    start,
    [
      ...[a, b].map((asset) => ({ type: "asset.add", params: { asset } })),
      { type: "page.update", params: { pageId, artboard: { width: 800, height: 600 } } },
      {
        type: "node.insert",
        params: {
          parentId: start.pages[pageId]!.rootId,
          node: {
            type: "section",
            style: { base: { width: 800, height: 600, position: "relative" } },
            children: [
              {
                type: "image",
                props: { assetId: a.id },
                style: half(0, { objectFit: "cover" }),
                a11y: { alt: "Photo" },
              },
              {
                type: "frame",
                style: half(400, {
                  backgroundLayers: [{ type: "image", assetId: b.id, size: "cover" }],
                }),
                children: [],
              },
            ],
          },
        },
      },
    ] as Parameters<typeof commit>[1],
    { actor: "user", ids: createId },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.error));
  const file = await packRune(made.doc, files);

  const open = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await open).setFiles({
    name: "large.rune",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(await file.arrayBuffer()),
  });
  await expect.poll(() => loaded(canvas(page).locator("img"))).toBe(1600);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("radio", { name: "PNG", exact: true }).check();
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Export file" }).click();
  const saved = testInfo.outputPath("large.png");
  await (await download).saveAs(saved);
  const colours = await page.evaluate(
    async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = 2;
      c.height = 1;
      const g = c.getContext("2d")!;
      g.drawImage(image, 0, 0, 2, 1);
      return [0, 1].map((x) => [...g.getImageData(x, 0, 1, 1).data.slice(0, 3)]);
    },
    (await readFile(saved)).toString("base64"),
  );
  for (const [i, want] of [
    [45, 175, 75],
    [55, 75, 215],
  ].entries()) {
    const far = Math.max(...want.map((v, c) => Math.abs(v - colours[i]![c]!)));
    expect(far, `${i ? "background" : "photo"} is ${colours[i]}`).toBeLessThan(25);
  }
});

test("a photograph keeps its pixels in the project, and a website gets a lighter copy", async ({
  page,
}) => {
  test.skip(BUILT, NEEDS_SOURCES);
  await page.goto("/#/none");
  const sizes = await page.evaluate(async (root) => {
    const load = (path: string) =>
      import(/* @vite-ignore */ `/@fs/${root}/apps/studio/src/${path}`);
    const { importImage } = await load("features/assets/import.ts");
    const { webPicture } = await load("editor/export/outgoing.ts");
    const { getPlatform } = await load("platform/index.ts");
    const c = document.createElement("canvas");
    c.width = 5000;
    c.height = 3000;
    const g = c.getContext("2d")!;
    g.fillStyle = "#2a9d8f";
    g.fillRect(0, 0, 5000, 3000);
    const photo = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), "image/jpeg"));
    const { asset } = await importImage(new File([photo], "photo.jpg", { type: "image/jpeg" }));
    const seen = async (file: Blob) => {
      const { width, height } = await createImageBitmap(file);
      return [width, height, file.type];
    };
    const web = await webPicture({ assets: { [asset.id]: asset } }, asset);
    return {
      kept: await seen(await getPlatform().blobs.getFile(asset.storage.sha256)),
      web: await seen(new Blob([web.bytes], { type: web.mime })),
    };
  }, ROOT);
  expect(sizes).toEqual({ kept: [5000, 3000, "image/jpeg"], web: [4096, 2458, "image/jpeg"] });
});
