/**
 * Every format against the canvas. One design holds a picture, a cropped picture, a background
 * picture and a font of the user's own; it is exported and the finished file is opened, drawn and
 * compared with what the app shows. Colours are compared roughly, so that a part that is blank or
 * missing is found and the smoothing of an edge is not.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { withPermission } from "../../../packages/print/tests/permission.ts";
import { expect, test } from "./fixtures.ts";
import { fontsIn, tiffAsPng } from "./pdf-tools.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..").replaceAll("\\", "/");
const SHOTS = resolve(root, ".tmp/export-files");
mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ timeout: 180_000 });
test.skip(
  !!process.env.RUNE_E2E_ENGINE,
  "imports source files, which the production build does not have",
);

/** Far wider than any font a computer falls back on. */
const FONT = readFileSync(resolve(root, "apps/desktop/src-tauri/fonts/unbounded-d84ca6bdf9.woff2"));
const [W, H] = [900, 600];
const BOXES = {
  photo: [40, 40],
  cropped: [460, 40],
  background: [40, 320],
  words: [460, 320],
} as const;
const [BW, BH] = [400, 240];
type Part = keyof typeof BOXES;
const PICTURES = ["photo", "cropped", "background"] as const;

/** Makes the design, stores it like any project, and exports it when a format is given. */
async function made(page: Page, format?: string, font = FONT) {
  // Not the start page: its clean-up of unused files could take the pictures.
  await page.goto("/#/none");
  return page.evaluate(
    async ([root, font, format, boxes]) => {
      const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
      const { commit, createDocument, createId } = await load("packages/document/src/index.ts");
      const { getPlatform } = await load("apps/studio/src/platform/index.ts");
      const platform = getPlatform();
      const store = async (
        kind: string,
        name: string,
        bytes: Uint8Array,
        mime: string,
        more = {},
      ) => {
        const blob = await platform.blobs.put(bytes, mime);
        const storage = {
          key: `local/${blob.sha256}`,
          sha256: blob.sha256,
          mime,
          bytes: blob.size,
        };
        return {
          id: createId("a"),
          kind,
          name,
          ...(kind === "image" && { origin: "upload" }),
          storage: { ...storage, ...more },
        };
      };
      /** Bands of plain colours side by side. */
      const photo = async (name: string, width: number, colours: string[]) => {
        const canvas = new OffscreenCanvas(width, 480);
        const g = canvas.getContext("2d")!;
        colours.forEach((colour, i) => {
          g.fillStyle = colour;
          g.fillRect((i * width) / colours.length, 0, width / colours.length, 480);
        });
        // Fine detail, so that the file has the size of a real picture.
        for (let i = 0; i < 1500; i++) {
          g.fillStyle = `rgb(${(i * 37) % 256} ${(i * 91) % 256} ${(i * 53) % 256} / 0.25)`;
          g.fillRect((i * 97) % width, (i * 53) % 480, 5, 5);
        }
        const file = await canvas.convertToBlob({ type: "image/png" });
        const bytes = new Uint8Array(await file.arrayBuffer());
        return store("image", name, bytes, "image/png", { width, height: 480 });
      };
      const a = await photo("Photo", 800, ["#2a9d8f", "#e9c46a"]);
      const b = await photo("Cropped", 1600, ["#ff00ff", "#ff00ff", "#1d3557", "#4cc9f0"]);
      const c = await photo("Background", 800, ["#e76f51", "#6a4c93"]);
      const bytes = Uint8Array.from(atob(font), (x) => x.charCodeAt(0));
      const wide = await store("font", "Own Wide Face", bytes, "font/woff2");

      const start = createDocument({ name: "Files", kind: "graphic" });
      const pageId = start.pageOrder[0];
      const at = ([left, top]: readonly number[], more: object) => ({
        base: { position: "absolute", left, top, width: 400, height: 240, ...more },
      });
      const cover = { objectFit: "cover" };
      const nodes = [
        {
          type: "image",
          props: { assetId: a.id },
          style: at(boxes.photo, cover),
          a11y: { alt: "Photo" },
        },
        {
          type: "image",
          props: { assetId: b.id, crop: { x: 0.5, y: 0, width: 0.5, height: 1 } },
          style: at(boxes.cropped, cover),
          a11y: { alt: "Cropped" },
        },
        {
          type: "frame",
          style: at(boxes.background, {
            backgroundLayers: [{ type: "image", assetId: c.id, size: "cover" }],
          }),
          children: [],
        },
        {
          type: "text",
          props: { text: "WAVES" },
          style: at(boxes.words, {
            fontSize: 72,
            lineHeight: 1.2,
            color: "#000000",
            fontFamily: { token: "font.own" },
          }),
        },
      ];
      const face = {
        family: "Own Wide Face",
        source: "asset",
        assetId: wide.id,
        weights: [400],
        fallback: "sans-serif",
      };
      const result = commit(
        start,
        [
          ...[a, b, c, wide].map((asset) => ({ type: "asset.add", params: { asset } })),
          { type: "token.upsert", params: { group: "font", key: "own", value: face } },
          { type: "page.update", params: { pageId, artboard: { width: 900, height: 600 } } },
          {
            type: "node.insert",
            params: {
              parentId: start.pages[pageId].rootId,
              node: {
                type: "section",
                style: {
                  base: {
                    width: 900,
                    height: 600,
                    position: "relative",
                    backgroundColor: "#ffffff",
                  },
                },
                children: nodes,
              },
            },
          },
        ],
        { actor: "user", ids: createId },
      );
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      if (!format) {
        await platform.projects.put(result.doc);
        return { id: result.doc.id as string, file: "", name: "", warnings: [] as string[] };
      }
      const { buildExport } = await load("apps/studio/src/editor/export/formats.ts");
      const out = await buildExport(
        result.doc,
        {
          format,
          pageIds: [pageId],
          scales: [1],
          viewportWidth: 1280,
          pattern: "page",
          selectionOnly: false,
        },
        { selection: [] },
      );
      const file = new Uint8Array(await out.blob.arrayBuffer());
      let text = "";
      for (let i = 0; i < file.length; i += 0x8000)
        text += String.fromCharCode(...file.subarray(i, i + 0x8000));
      return {
        id: "",
        file: btoa(text),
        name: out.fileName as string,
        warnings: out.warnings as string[],
      };
    },
    [root, font.toString("base64"), format, BOXES] as const,
  );
}

/** What of a picture is looked at: a mean colour for each cell of a grid, and how far ink reaches. */
interface Look {
  cells: number[][];
  ink: number;
}
const GRID = [8, 4] as const;

/** Looks at parts of a picture, which is first drawn as large as the design. */
function look(page: Page, file: Buffer, type: string, areas: readonly (readonly number[])[]) {
  return page.evaluate(
    async ([file, type, areas, [W, H], [across, down]]) => {
      const image = new Image();
      image.src = `data:${type};base64,${file}`;
      await image.decode();
      const g = new OffscreenCanvas(W, H).getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.fillStyle = "#fff";
      g.fillRect(0, 0, W, H);
      g.drawImage(image, 0, 0, W, H);
      return areas.map(([x, y, w, h]) => {
        const { data } = g.getImageData(x!, y!, w!, h!);
        const cells = Array.from({ length: across * down }, () => [0, 0, 0, 0]);
        let ink = 0;
        for (let i = 0; i < data.length; i += 4) {
          const [px, py] = [(i / 4) % w!, Math.floor(i / 4 / w!)];
          const cell =
            cells[Math.floor((py * down) / h!) * across + Math.floor((px * across) / w!)]!;
          for (let k = 0; k < 3; k++) cell[k]! += data[i + k]!;
          cell[3]!++;
          if (data[i + 1]! < 128) ink = Math.max(ink, px);
        }
        return { cells: cells.map((c) => c.slice(0, 3).map((v) => v / c[3]!)), ink };
      });
    },
    [file.toString("base64"), type, areas, [W, H], GRID] as const,
  ) as Promise<Look[]>;
}
const apart = (a: Look, b: Look) =>
  Math.max(...a.cells.flatMap((cell, i) => cell.map((v, k) => Math.abs(v - b.cells[i]![k]!))));

const AREAS = Object.values(BOXES).map(([x, y]) => [x, y, BW, BH]);
let canvasLook: Look[] | null = null;

/** The design as the app shows it, photographed. */
async function onCanvas(page: Page): Promise<Look[]> {
  if (canvasLook) return canvasLook;
  const { id } = await made(page);
  await page.goto(`/#/p/${id}`);
  await page.reload();
  const section = page.frameLocator('iframe[title="Page preview"]').locator("section").first();
  await section.locator("img").first().waitFor();
  await page.waitForTimeout(1500);
  const png = await section.screenshot();
  writeFileSync(resolve(SHOTS, "canvas.png"), png);
  canvasLook = await look(page, png, "image/png", AREAS);
  return canvasLook;
}

const NAMES = Object.keys(BOXES) as Part[];
/** Which parts of a drawn page are not what the canvas shows. */
function faults(found: Look[], canvas: Look[], tolerance: number): string[] {
  return NAMES.filter((name, i) =>
    name === "words"
      ? Math.abs(found[i]!.ink - canvas[i]!.ink) > 14
      : apart(found[i]!, canvas[i]!) > tolerance,
  );
}

/** Pictures inside a package, by name. */
const picturesIn = (files: Record<string, Uint8Array>) =>
  Object.entries(files).filter(([name]) => /\.(png|jpe?g|webp|avif)$/.test(name));
const mime = (name: string) =>
  `image/${name.split(".").at(-1)!.replace("jpg", "jpeg").replace("svg", "svg+xml")}`;

/** Which of these parts no picture of the package shows. */
async function absent(
  page: Page,
  format: string,
  files: Record<string, Uint8Array>,
  canvas: Look[],
  parts: readonly Part[],
) {
  const seen: Look[] = [];
  for (const [name, bytes] of picturesIn(files)) {
    const file = Buffer.from(bytes);
    writeFileSync(resolve(SHOTS, `${format}-${name.replaceAll("/", "-")}`), file);
    seen.push(...(await look(page, file, mime(name), [[0, 0, W, H]])));
  }
  return parts.filter((p) => !seen.some((s) => apart(s, canvas[NAMES.indexOf(p)]!) < 40));
}

test("the canvas itself shows all four", async ({ page }) => {
  const [photo, cropped, background, words] = await onCanvas(page);
  const near = (l: Look, cell: number, colour: number[]) =>
    expect(Math.max(...l.cells[cell]!.map((v, k) => Math.abs(v - colour[k]!)))).toBeLessThan(45);
  near(photo!, 1, [42, 157, 143]);
  near(photo!, 6, [233, 196, 106]);
  near(cropped!, 1, [29, 53, 87]);
  near(cropped!, 6, [76, 201, 240]);
  near(background!, 1, [231, 111, 81]);
  near(background!, 6, [106, 76, 147]);
  // Arial would end near 290.
  expect(words!.ink).toBeGreaterThan(330);
});

for (const format of ["png", "jpeg", "webp", "avif", "bmp", "tiff", "svg"] as const) {
  test(`${format} shows what the canvas shows`, async ({ page }) => {
    const canvas = await onCanvas(page);
    if (format === "avif") {
      await page.goto("/#/none");
      const { can, offered } = await page.evaluate(async () => {
        const path = "/src/editor/export/settings.ts";
        const { writable } = await import(/* @vite-ignore */ path);
        const canvas = new OffscreenCanvas(1, 1);
        canvas.getContext("2d");
        const blob = await canvas.convertToBlob({ type: "image/avif" });
        return { can: blob.type === "image/avif", offered: writable("avif") as boolean };
      });
      // The dialog offers what the browser can write, and nothing else.
      expect(offered).toBe(can);
      if (!can) {
        await expect(made(page, format)).rejects.toThrow("This browser cannot write AVIF.");
        test.skip(true, "this browser cannot write AVIF, and Rune does not offer it here");
      }
    }
    const out = await made(page, format);
    let file: Buffer = Buffer.from(out.file, "base64");
    let type = format === "svg" ? "image/svg+xml" : `image/${format}`;
    if (format === "tiff") {
      file = tiffAsPng(file);
      type = "image/png";
    }
    writeFileSync(resolve(SHOTS, `${format}.${type.split("/")[1]!.replace("+xml", "")}`), file);
    expect(faults(await look(page, file, type, AREAS), canvas, 40)).toEqual([]);
  });
}

/** The first page of a PDF without what lies outside the cut, drawn by pdf.js. */
async function drawn(page: Page, pdf: string): Promise<Buffer> {
  const png = await page.evaluate(
    async ([root, file]) => {
      const base = "apps/studio/node_modules/pdfjs-dist/build";
      const js = await import(/* @vite-ignore */ `/@fs/${root}/${base}/pdf.mjs`);
      js.GlobalWorkerOptions.workerSrc = `/@fs/${root}/${base}/pdf.worker.mjs`;
      const data = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
      const sheet = await (await js.getDocument({ data }).promise).getPage(1);
      const [x0, y0, x1, y1] = sheet.view;
      // The trimmed page in the middle of its sheet.
      const [width, height] = [900 * 0.75, 600 * 0.75];
      const [left, top] = [(x1 - x0 - width) / 2, (y1 - y0 - height) / 2];
      const scale = 900 / width;
      const viewport = sheet.getViewport({
        scale,
        offsetX: -left * scale,
        offsetY: -top * scale,
      });
      const canvas = document.createElement("canvas");
      canvas.width = 900;
      canvas.height = 600;
      await sheet.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
      return canvas.toDataURL("image/png").split(",")[1]!;
    },
    [root, pdf] as const,
  );
  return Buffer.from(png, "base64");
}

for (const format of ["pdf", "print"] as const) {
  test(`${format} shows what the canvas shows`, async ({ page }) => {
    const canvas = await onCanvas(page);
    const out = await made(page, format);
    const file = await drawn(page, out.file);
    writeFileSync(resolve(SHOTS, `${format}.png`), file);
    // Inks are duller than light.
    const tolerance = format === "print" ? 90 : 40;
    expect(faults(await look(page, file, "image/png", AREAS), canvas, tolerance)).toEqual([]);
  });
}

test("a font whose maker forbids embedding stays out of files, and Rune says so", async ({
  page,
}) => {
  const canvas = await onCanvas(page);
  const forbidden = Buffer.from(withPermission(FONT, 2));
  const why = "its maker does not allow this font inside a file";

  // On paper the words are a picture of the real letters, never of a system font.
  const print = await made(page, "print", forbidden);
  expect(print.warnings.join(" ")).toContain(why);
  // The only font is the one of the unseen words over that picture, which has no letters to see.
  expect(fontsIn(Buffer.from(print.file, "base64"))).toEqual([{ name: "RuneText", drawn: 0 }]);
  // The same search finds the font when its maker allows it.
  const allowed = fontsIn(Buffer.from((await made(page, "print")).file, "base64"));
  expect(allowed.some((f) => f.name !== "RuneText" && f.drawn > 0)).toBe(true);
  const png = await drawn(page, print.file);
  writeFileSync(resolve(SHOTS, "print-forbidden.png"), png);
  expect(faults(await look(page, png, "image/png", AREAS), canvas, 90)).toEqual([]);

  const svg = await made(page, "svg", forbidden);
  expect(svg.warnings.join(" ")).toContain(`Own Wide Face is not in the SVG, because ${why}`);
  expect(Buffer.from(svg.file, "base64").toString()).not.toContain('font-family:"Own Wide Face"');

  // A website needs the file, so there the user is asked to look at the licence.
  for (const format of ["website", "react"]) {
    const { warnings } = await made(page, format, forbidden);
    expect(warnings).toContain(`Check the licence of Own Wide Face before you publish: ${why}.`);
  }
});

test("a website shows what the canvas shows", async ({ page, baseURL }) => {
  const canvas = await onCanvas(page);
  const files = unzipSync(Buffer.from((await made(page, "website")).file, "base64"));
  const kinds: Record<string, string> = {
    html: "text/html",
    css: "text/css",
    js: "text/javascript",
  };
  await page.route(`${baseURL}/__site/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__site/", "");
    const body = files[path];
    if (!body) return route.fulfill({ status: 404, body: "" });
    const contentType = kinds[path.split(".").at(-1)!] ?? "application/octet-stream";
    return route.fulfill({ body: Buffer.from(body), contentType });
  });
  await page.goto(`${baseURL}/__site/index.html`);
  await page.evaluate(() => document.fonts.ready);
  const png = await page.locator("section").first().screenshot();
  writeFileSync(resolve(SHOTS, "website.png"), png);
  await page.goto("/#/none");
  expect(faults(await look(page, png, "image/png", AREAS), canvas, 40)).toEqual([]);
});

test("a React project holds the pictures and the font", async ({ page }) => {
  const canvas = await onCanvas(page);
  const files = unzipSync(Buffer.from((await made(page, "react")).file, "base64"));
  expect(await absent(page, "react", files, canvas, PICTURES)).toEqual([]);
  expect(Object.values(files).some((f) => Buffer.from(f).equals(FONT))).toBe(true);
});

test("PowerPoint gets the pictures and the name of the font", async ({ page }) => {
  const canvas = await onCanvas(page);
  const files = unzipSync(Buffer.from((await made(page, "pptx")).file, "base64"));
  expect(await absent(page, "pptx", files, canvas, PICTURES)).toEqual([]);
  expect(Buffer.from(files["ppt/slides/slide1.xml"]!).toString()).toContain("Own Wide Face");
});

test("an email gets its pictures and says what it leaves out", async ({ page }) => {
  const canvas = await onCanvas(page);
  const out = await made(page, "email");
  const files = unzipSync(Buffer.from(out.file, "base64"));
  expect(await absent(page, "email", files, canvas, ["photo", "cropped"])).toEqual([]);
  expect(out.warnings.join(" ")).toContain("background pictures");
});

for (const format of ["contact", "icons", "sprite"] as const) {
  test(`${format}: the page is on it with its pictures`, async ({ page }) => {
    await page.goto("/#/none");
    const out = await made(page, format);
    const bytes = Buffer.from(out.file, "base64");
    const files = out.name.endsWith(".zip") ? unzipSync(bytes) : { [out.name]: bytes };
    const [name, file] = Object.entries(files).find(
      ([n]) => /\.(png|svg)$/.test(n) && (format !== "icons" || n.includes("512")),
    )!;
    writeFileSync(resolve(SHOTS, `${format}-${name.replaceAll("/", "-")}`), file);
    // The page is smaller here, so its six colours are looked for wherever they are.
    const shares = await page.evaluate(
      async ([file, type]) => {
        const image = new Image();
        image.src = `data:${type};base64,${file}`;
        await image.decode();
        const g = new OffscreenCanvas(300, 300).getContext("2d")!;
        g.drawImage(image, 0, 0, 300, 300);
        const { data } = g.getImageData(0, 0, 300, 300);
        return [
          [42, 157, 143],
          [233, 196, 106],
          [29, 53, 87],
          [76, 201, 240],
          [231, 111, 81],
          [106, 76, 147],
        ].map((colour) => {
          let count = 0;
          for (let i = 0; i < data.length; i += 4)
            if (colour.every((v, k) => Math.abs(v - data[i + k]!) < 35)) count++;
          return count / 90_000;
        });
      },
      [Buffer.from(file).toString("base64"), mime(name)] as const,
    );
    for (const share of shares) expect(share).toBeGreaterThan(0.01);
  });
}

for (const format of ["gif", "apng", "webp", "webm-vp9"] as const) {
  test(`a page as a film, written as ${format}, shows what the canvas shows`, async ({ page }) => {
    const canvas = await onCanvas(page);
    const { id } = await made(page);
    const { file, dropped } = await page.evaluate(
      async ([root, id, format]) => {
        const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
        const studio = "apps/studio/src/composition";
        const { commit, createComposition, createId } = await load(
          "packages/document/src/index.ts",
        );
        const { getPlatform } = await load("apps/studio/src/platform/index.ts");
        const { measurePage } = await load(`${studio}/measure-page.ts`);
        const { pageLayers } = await load(`${studio}/page-layers.ts`);
        const { renderAssets } = await load(`${studio}/assets.ts`);
        const { loadEngine } = await load(`${studio}/engine.ts`);
        const doc = await getPlatform().projects.get(id);
        const measured = await measurePage(doc, doc.pageOrder[0]);
        const film = createComposition({
          width: 900,
          height: 600,
          fps: 10,
          duration: 0.5,
          background: "#ffffff",
        });
        const { layers, dropped } = pageLayers(measured.doc, film, measured, measured.elements);
        const result = commit(
          doc,
          [
            // The cropped picture comes along as a file that holds only what is seen of it.
            ...measured.added.map((asset: object) => ({ type: "asset.add", params: { asset } })),
            { type: "composition.add", params: { composition: film } },
            { type: "layer.add", params: { compositionId: film.id, layers } },
          ],
          { actor: "user", ids: createId },
        );
        if (!result.ok) throw new Error(JSON.stringify(result.error));
        const engine = await loadEngine();
        const request = {
          doc: result.doc,
          compositionId: film.id,
          assets: renderAssets(() => result.doc),
          scale: 1,
          fps: 10,
          signal: new AbortController().signal,
        };
        const blob: Blob =
          format === "webm-vp9"
            ? await engine.exportVideo({ ...request, format, quality: "high" })
            : await engine.exportAnimation({
                ...request,
                type: format,
                transparent: false,
                colours: 256,
                dither: true,
                imageQuality: 0.95,
              });
        // The first frame, as this browser shows the finished file.
        const url = URL.createObjectURL(blob);
        const g = Object.assign(document.createElement("canvas"), { width: 900, height: 600 });
        if (format === "webm-vp9") {
          const video = Object.assign(document.createElement("video"), { src: url, muted: true });
          await new Promise((done, fail) => {
            video.onloadeddata = done;
            video.onerror = () => fail(new Error("The film does not open"));
          });
          // Before it is told to show a picture, there may be none to draw.
          const shown = new Promise((done) => video.addEventListener("seeked", done));
          video.currentTime = 0.01;
          await shown;
          g.getContext("2d")!.drawImage(video, 0, 0, 900, 600);
        } else {
          const image = Object.assign(new Image(), { src: url });
          await image.decode();
          g.getContext("2d")!.drawImage(image, 0, 0, 900, 600);
        }
        return { file: g.toDataURL("image/png").split(",")[1]!, dropped: dropped as string[] };
      },
      [root, id, format] as const,
    );
    const png = Buffer.from(file, "base64");
    writeFileSync(resolve(SHOTS, `film-${format}.png`), png);
    expect(faults(await look(page, png, "image/png", AREAS), canvas, 45)).toEqual([]);
    // Nothing of this page had to stay behind.
    expect(dropped).toEqual([]);
  });
}

test("a .rune file opens in a clean browser with all four", async ({ page, browser, baseURL }) => {
  const canvas = await onCanvas(page);
  const out = await made(page, "rune");
  const file = resolve(SHOTS, "files.rune");
  writeFileSync(file, Buffer.from(out.file, "base64"));
  // Nothing of the first browser is there: no stored files, no fonts.
  const clean = await browser.newContext(baseURL ? { baseURL } : {});
  try {
    const other = await clean.newPage();
    await other.goto("/");
    const chooser = other.waitForEvent("filechooser");
    await other.getByRole("button", { name: "More", exact: true }).click();
    await other.getByRole("menuitem", { name: "Import .rune" }).click();
    await (await chooser).setFiles(file);
    const section = other.frameLocator('iframe[title="Page preview"]').locator("section").first();
    await section.locator("img").first().waitFor();
    await other.waitForTimeout(1500);
    const png = await section.screenshot();
    writeFileSync(resolve(SHOTS, "rune.png"), png);
    expect(faults(await look(page, png, "image/png", AREAS), canvas, 30)).toEqual([]);
  } finally {
    await clean.close();
  }
});
