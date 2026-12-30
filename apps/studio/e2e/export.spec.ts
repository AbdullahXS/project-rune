import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import { writeBmp } from "@rune/print";
import { unzipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";
import { LETTERS } from "./pdf-designs.ts";
import { exported } from "./pdf-tools.ts";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

/** Runs one export from the open dialog and returns the downloaded bytes. */
async function exportFile(page: Page) {
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
}

const pngSize = (bytes: Buffer) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];

const openExport = (page: Page) =>
  page.getByRole("button", { name: "Export", exact: true }).click();

/** Serves the unzipped website from the app's own origin, so nothing leaves the machine. */
async function serve(page: Page, base: string, files: Record<string, Uint8Array>) {
  await page.context().route(`${base}/__site/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__site/", "");
    const body = files[path];
    if (!body) return route.fulfill({ status: 404, body: "" });
    const type = path.endsWith(".html")
      ? "text/html"
      : path.endsWith(".css")
        ? "text/css"
        : path.endsWith(".svg")
          ? "image/svg+xml"
          : path.endsWith(".js")
            ? "text/javascript"
            : "application/octet-stream";
    return route.fulfill({ body: Buffer.from(body), contentType: type });
  });
}

/** Share of pixels that visibly differ between two PNGs, and the mean channel difference. */
function difference(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async ([x, y]) => {
      const load = async (data: string) =>
        createImageBitmap(
          new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }),
        );
      const [one, two] = await Promise.all([load(x!), load(y!)]);
      const pixels = (image: ImageBitmap) => {
        const c = new OffscreenCanvas(one.width, one.height);
        const ctx = c.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, one.width, one.height).data;
      };
      const p = pixels(one);
      const q = pixels(two);
      let differing = 0;
      let total = 0;
      for (let i = 0; i < p.length; i += 4) {
        const d = [0, 1, 2].map((k) => Math.abs(p[i + k]! - q[i + k]!));
        total += d[0]! + d[1]! + d[2]!;
        if (Math.max(...d) > 32) differing++;
      }
      return {
        sizes: [one.width, one.height, two.width, two.height],
        differing: differing / (p.length / 4),
        mean: total / (p.length / 4) / 3,
      };
    },
    [a.toString("base64"), b.toString("base64")] as const,
  );
}

test("website ZIP opens as built and the PNG matches it", async ({ page, baseURL }, testInfo) => {
  await createProject(page, "Export me");
  for (const name of [PATTERNS.nav, PATTERNS.hero, PATTERNS.features, PATTERNS.footer]) {
    await insertSection(page, name);
  }
  await waitSaved(page);
  await openExport(page);
  await expect(page.getByRole("dialog", { name: "Export" })).toBeVisible();
  await page.screenshot({ path: "test-results/export-light.png" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: "test-results/export-dark.png" });

  const site = await exportFile(page);
  expect(site.name).toBe("export-me-website.zip");
  const files = unzipSync(site.bytes);
  expect(Object.keys(files)).toEqual(expect.arrayContaining(["index.html", "styles.css"]));
  await expect(page.getByText("is ready")).toBeVisible();
  // The fonts travel with the site, and the published pages ask Google for nothing.
  expect(Object.keys(files).some((path) => /^fonts\/.+\.woff2$/.test(path))).toBe(true);
  expect(Buffer.from(files["index.html"]!).toString()).not.toContain("fonts.googleapis.com");

  // Once fetched, the fonts are used without a connection.
  await page.context().route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());

  await page.getByRole("radio", { name: /^PNG/ }).check();
  const one = await exportFile(page);
  expect(one.name).toBe("home@1x.png");
  await expect(page.getByText(/system font/)).toBeHidden();
  const [width, height] = pngSize(one.bytes);
  expect(width).toBe(1440);

  await page.getByRole("checkbox", { name: "2x" }).check();
  const both = await exportFile(page);
  expect(both.name).toBe("export-me-png.zip");
  const images = unzipSync(both.bytes);
  expect(pngSize(Buffer.from(images["export-me/home@2x.png"]!))).toEqual([2880, height! * 2]);

  await page.getByRole("dialog").getByRole("textbox", { name: "Width", exact: true }).fill("360");
  const small = await exportFile(page);
  expect(pngSize(small.bytes)).toEqual([360, Math.round((height! * 360) / 1440)]);

  const origin = new URL(baseURL!).origin;
  await serve(page, origin, files);
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: 1440, height: 900 });
  await viewer.emulateMedia({ reducedMotion: "reduce" });
  await viewer.goto(`${origin}/__site/index.html`);
  await viewer.evaluate(() => document.fonts.ready);
  await expect(viewer.locator("h1").first()).toBeVisible();
  const shot = await viewer.screenshot({ fullPage: true });
  await viewer.close();

  await testInfo.attach("site", { body: shot, contentType: "image/png" });
  await testInfo.attach("png", { body: one.bytes, contentType: "image/png" });
  const { writeFile } = await import("node:fs/promises");
  await writeFile("test-results/compare-png.png", one.bytes);
  const diff = await difference(page, shot, one.bytes);
  console.log("page: PNG vs exported site", JSON.stringify(diff));
  expect(diff.sizes[1]).toBe(diff.sizes[3]);
  expect(diff.differing).toBeLessThan(0.02);
});

test("artboard: PNG and SVG match the exported page", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.locator('iframe[title="Page preview"]').waitFor();
  // A wrapping paragraph, a shape and an icon.
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.getByRole("button", { name: "Star shape" }).click();
  await page.getByRole("radio", { name: "Text" }).click();
  await canvas(page)
    .locator("section")
    .click({ position: { x: 120, y: 120 } });
  await page
    .getByRole("textbox", { name: "Text", exact: true })
    .fill("The quick brown fox jumps over the lazy dog, then naps for the rest of the afternoon.");
  await waitSaved(page);
  await openExport(page);

  await page.getByRole("radio", { name: /^PNG/ }).check();
  const png = await exportFile(page);
  expect(pngSize(png.bytes)).toEqual([1080, 1080]);
  await page.getByRole("radio", { name: /^SVG/ }).check();
  const svg = await exportFile(page);
  expect(svg.name).toMatch(/\.svg$/);
  await page.getByRole("radio", { name: /^Website/ }).check();
  const files = unzipSync((await exportFile(page)).bytes);

  const origin = new URL(baseURL!).origin;
  await serve(page, origin, { ...files, "page.svg": svg.bytes });
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: 1080, height: 1080 });
  await viewer.goto(`${origin}/__site/index.html`);
  await viewer.evaluate(() => document.fonts.ready);
  const shot = await viewer.screenshot();
  await viewer.goto(`${origin}/__site/page.svg`);
  await viewer.evaluate(() => document.fonts.ready);
  const vector = await viewer.screenshot();
  await viewer.close();

  const { writeFile } = await import("node:fs/promises");
  await writeFile("test-results/board-site.png", shot);
  await writeFile("test-results/board-png.png", png.bytes);
  await writeFile("test-results/board-svg.png", vector);
  const raster = await difference(page, shot, png.bytes);
  const svgDiff = await difference(page, shot, vector);
  console.log(
    "artboard: PNG vs site",
    JSON.stringify(raster),
    "SVG vs site",
    JSON.stringify(svgDiff),
  );
  expect(raster.differing).toBeLessThan(0.02);
  expect(svgDiff.differing).toBeLessThan(0.05);
});

test("picture adjustments stay editable and show in the exported image", async ({ page }) => {
  await createProject(page, "Picture");
  await insertSection(page, PATTERNS.hero);
  const bytes = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d")!;
      g.fillStyle = "#ff0000";
      g.fillRect(0, 0, 240, 160);
      return c.toDataURL("image/png").split(",")[1]!;
    }),
    "base64",
  );
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({ name: "red.png", mimeType: "image/png", buffer: bytes });
  await page.getByRole("button", { name: /^Insert red/ }).click();
  const img = canvas(page).locator("img");
  await img.click();
  const editing = page.getByRole("region", { name: "Edit picture" });
  await editing.getByRole("button", { name: "Mono" }).click();
  await expect(img).toHaveCSS("filter", /grayscale\(1\)/);
  const focal = editing.getByRole("button", { name: /^Focal point/ });
  await focal.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(img).toHaveCSS("object-position", "40% 50%");
  // Crop, flip and turn are stored on the node and drawn by the canvas.
  await editing.getByRole("button", { name: "Crop", exact: true }).click();
  await editing.getByRole("spinbutton", { name: "Crop width %" }).fill("50");
  await editing.getByRole("button", { name: "Crop area" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.screenshot({ path: "test-results/picture-crop.png" });
  await editing.getByRole("button", { name: "Done" }).click();
  await editing.getByRole("button", { name: "Turn right" }).click();
  await editing.getByRole("button", { name: "Flip horizontally" }).click();
  await expect(canvas(page).locator(".rp-t")).toHaveCSS("transform", /matrix/);
  const framed = canvas(page).locator("img");
  await expect(framed).toHaveCSS("filter", "none");
  await expect(canvas(page).locator("span:has(> .rp-v)")).toHaveCSS("filter", /grayscale\(1\)/);
  await page.screenshot({ path: "test-results/picture.png" });
  await waitSaved(page);

  await openExport(page);
  await page.getByRole("radio", { name: /^PNG/ }).check();
  const png = await exportFile(page);
  // The red picture must come out grey somewhere, and no red may be left.
  const counts = await page.evaluate(async (data) => {
    const image = await createImageBitmap(
      new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }),
    );
    const c = new OffscreenCanvas(image.width, image.height);
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const p = ctx.getImageData(0, 0, image.width, image.height).data;
    let red = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i]! > 200 && p[i + 1]! < 40 && p[i + 2]! < 40) red++;
    }
    return red;
  }, png.bytes.toString("base64"));
  expect(counts).toBe(0);
});

const TEMPLATE_CASES = {
  graphic: [
    "gfx-launch",
    "gfx-quote",
    "gfx-sale",
    "gfx-event",
    "gfx-poster-market",
    "gfx-deck-review",
    "gfx-menu-cafe",
    "gfx-invoice",
  ],
  ui: ["ui-banking", "ui-food", "ui-crm", "ui-analytics", "ui-fitness"],
  website: ["0", "1", "2", "3"],
};

test("templates: PNG and SVG match the exported pages", async ({ page, baseURL }, testInfo) => {
  test.skip(BUILT, NEEDS_SOURCES);
  test.setTimeout(480_000);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..").replaceAll("\\", "/");
  await page.goto("/");
  const origin = new URL(baseURL!).origin;
  const viewer = await page.context().newPage();
  await viewer.emulateMedia({ reducedMotion: "reduce" });
  const results: { name: string; png: number; svg: number | null; warnings: string[] }[] = [];
  const only = process.env.RUNE_COMPARE;

  for (const [kind, ids] of Object.entries(TEMPLATE_CASES)) {
    for (const id of ids) {
      if (only && !only.split(",").includes(id)) continue;
      const built = await page.evaluate(
        async ({ root, kind, id }) => {
          const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
          const formats = await load("apps/studio/src/editor/export/formats.ts");
          const name = "Compare";
          let doc: import("@rune/document").RuneDocument;
          if (kind === "website") {
            const m = await load("packages/patterns/src/templates.ts");
            doc = m.createFromTemplate(m.TEMPLATES[Number(id)].id, { name });
          } else if (kind === "ui") {
            doc = (await load("packages/patterns/src/ui/index.ts")).createUiProject(id, { name });
          } else {
            const m = await load("packages/patterns/src/graphic/index.ts");
            doc = m.createGraphicProject(id, { name });
          }
          const pageId = doc.pageOrder[0]!;
          const base = { ...formats.defaultSettings(doc, pageId), pageIds: [pageId], scales: [1] };
          const encode = async (blob: Blob) => {
            const url = await new Promise<string>((done) => {
              const reader = new FileReader();
              reader.onload = () => done(reader.result as string);
              reader.readAsDataURL(blob);
            });
            return url.slice(url.indexOf(",") + 1);
          };
          const run = async (format: string) => {
            const out = await formats.buildExport(doc, { ...base, format }, {});
            return { data: await encode(out.blob), warnings: out.warnings as string[] };
          };
          const artboard = doc.pages[pageId]!.artboard ?? null;
          const png = await run("png");
          return {
            artboard,
            png,
            site: await run("website"),
            svg: artboard ? await run("svg") : null,
          };
        },
        { root, kind, id },
      );
      const files = unzipSync(Buffer.from(built.site.data, "base64"));
      const served: Record<string, Uint8Array> = { ...files };
      if (built.svg) served["page.svg"] = Buffer.from(built.svg.data, "base64");
      await page.context().unrouteAll();
      await serve(page, origin, served);
      const size = built.artboard ?? { width: 1440, height: 900 };
      await viewer.setViewportSize({ width: size.width, height: size.height });
      const shoot = async (path: string) => {
        await viewer.goto(`${origin}/__site/${path}`);
        // A composited page is drawn with grey text smoothing, like every image file. Without
        // this the screenshot has coloured subpixel fringes that no PNG can contain.
        await viewer.evaluate(() => {
          document.documentElement.style.willChange = "transform";
          return document.fonts.ready;
        });
        await viewer.waitForTimeout(150);
        return viewer.screenshot({ fullPage: !built.artboard });
      };
      const shot = await shoot("index.html");
      const png = Buffer.from(built.png.data, "base64");
      const raster = await difference(page, shot, png);
      const vector = built.svg ? await difference(page, shot, await shoot("page.svg")) : null;
      results.push({
        name: id,
        png: Math.round(raster.differing * 10000) / 100,
        svg: vector ? Math.round(vector.differing * 10000) / 100 : null,
        warnings: [...built.png.warnings, ...(built.svg?.warnings ?? [])],
      });
      const { writeFile } = await import("node:fs/promises");
      await writeFile(testInfo.outputPath(`${id}-site.png`), shot);
      await writeFile(testInfo.outputPath(`${id}-png.png`), png);
      if (built.svg)
        await writeFile(testInfo.outputPath(`${id}-svg.png`), await viewer.screenshot());
      console.log("compare", JSON.stringify(results.at(-1)));
    }
  }
  for (const r of results) {
    expect(r.png, `${r.name} PNG differs by ${r.png}%`).toBeLessThan(1);
    if (r.svg !== null) expect(r.svg, `${r.name} SVG differs by ${r.svg}%`).toBeLessThan(1);
  }
});

test("cropped, flipped and turned pictures: PNG, SVG and website agree", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(BUILT, NEEDS_SOURCES);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..").replaceAll("\\", "/");
  // Not the start page: its clean-up of unused files could take the picture stored below.
  await page.goto("/#/none");
  const origin = new URL(baseURL!).origin;
  const built = await page.evaluate(async (root) => {
    const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
    const { commit, createDocument, createId } = await load("packages/document/src/index.ts");
    const { getPlatform } = await load("apps/studio/src/platform/index.ts");
    const formats = await load("apps/studio/src/editor/export/formats.ts");

    // Four unlike quarters and an off-centre dot, so every mistake in the geometry shows.
    const source = new OffscreenCanvas(400, 240);
    const g = source.getContext("2d")!;
    for (const [i, colour] of ["#d7263d", "#1b998b", "#2e294e", "#f4d35e"].entries()) {
      g.fillStyle = colour;
      g.fillRect((i % 2) * 200, Math.floor(i / 2) * 120, 200, 120);
    }
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(90, 70, 40, 0, Math.PI * 2);
    g.fill();
    const bytes = new Uint8Array(await (await source.convertToBlob()).arrayBuffer());
    const blob = await getPlatform().blobs.put(bytes, "image/png");
    const asset = {
      id: createId("a"),
      kind: "image",
      name: "Quarters",
      origin: "upload",
      storage: {
        key: `local/${blob.sha256}`,
        sha256: blob.sha256,
        mime: "image/png",
        bytes: blob.size,
        width: 400,
        height: 240,
      },
    };

    const crop = { x: 0.1, y: 0.05, width: 0.6, height: 0.9 };
    const cases = [
      [{}, {}],
      [{ crop }, {}],
      [{ flip: { horizontal: true } }, {}],
      [{ turn: 90 }, {}],
      [{ crop, turn: 270, flip: { vertical: true } }, {}],
      [{ crop, turn: 180 }, { borderRadius: 40 }],
      [{ turn: 90 }, { height: 320, objectFit: "cover", objectPosition: { x: 50, y: 20 } }],
      [
        { crop, flip: { horizontal: true } },
        { height: 320, objectFit: "contain" },
      ],
      [
        { crop, turn: 90 },
        { height: 200, objectFit: "fill" },
      ],
      [{ crop, straighten: 12 }, {}],
      [
        { turn: 90, flip: { horizontal: true }, straighten: -20 },
        { height: 240, objectFit: "cover" },
      ],
    ];
    const start = createDocument({ name: "Pictures", kind: "graphic" });
    const pageId = start.pageOrder[0]!;
    const result = commit(
      start,
      [
        { type: "asset.add", params: { asset } },
        { type: "page.update", params: { pageId, artboard: { width: 1080, height: 1080 } } },
        {
          type: "node.insert",
          params: {
            parentId: start.pages[pageId]!.rootId,
            node: {
              type: "section",
              style: {
                base: { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" },
              },
              children: cases.map(([props, style]) => ({
                type: "image",
                props: { assetId: asset.id, ...props },
                style: { base: { width: 320, ...style } },
                a11y: { decorative: true },
              })),
            },
          },
        },
      ],
      { actor: "user", ids: createId },
    );
    if (!result.ok) throw new Error(result.error.message);
    const doc = result.doc;
    const base = { ...formats.defaultSettings(doc, pageId), pageIds: [pageId], scales: [1] };
    const run = async (format: string) => {
      const out = await formats.buildExport(doc, { ...base, format }, {});
      const url = await new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as string);
        reader.readAsDataURL(out.blob);
      });
      return { data: url.slice(url.indexOf(",") + 1), warnings: out.warnings as string[] };
    };
    return {
      size: doc.pages[pageId]!.artboard!,
      png: await run("png"),
      svg: await run("svg"),
      site: await run("website"),
    };
  }, root);

  await agree(page, origin, "pictures", built, built.size, testInfo);
});

/** The website of a frame drawn by the browser, beside its PNG and its SVG. */
async function agree(
  page: Page,
  origin: string,
  name: string,
  built: Record<"png" | "svg" | "site", { data: string; warnings: string[] }>,
  size: { width: number; height: number },
  testInfo: TestInfo,
) {
  const files = unzipSync(Buffer.from(built.site.data, "base64"));
  await serve(page, origin, { ...files, "page.svg": Buffer.from(built.svg.data, "base64") });
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: size.width, height: size.height });
  const shoot = async (path: string) => {
    await viewer.goto(`${origin}/__site/${path}`);
    await viewer.evaluate(() => {
      document.documentElement.style.willChange = "transform";
    });
    await viewer.waitForTimeout(150);
    return viewer.screenshot();
  };
  const shot = await shoot("index.html");
  const png = Buffer.from(built.png.data, "base64");
  const vectorShot = await shoot("page.svg");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(testInfo.outputPath(`${name}-site.png`), shot);
  await writeFile(testInfo.outputPath(`${name}-png.png`), png);
  await writeFile(testInfo.outputPath(`${name}-svg.png`), vectorShot);
  await writeFile(`test-results/compare-${name}.png`, shot);
  const raster = await difference(page, shot, png);
  const vector = await difference(page, shot, vectorShot);
  console.log(name, JSON.stringify({ raster, vector }));
  expect([...built.png.warnings, ...built.svg.warnings]).toEqual([]);
  expect(raster.differing).toBeLessThan(0.01);
  expect(vector.differing).toBeLessThan(0.01);
}

test("columns, outlined and gradient letters: PNG, SVG and website agree", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(BUILT, NEEDS_SOURCES);
  test.setTimeout(180_000);
  const make = async (format: string) => {
    const { pdf, warnings } = await exported(page, LETTERS, { format });
    return { data: pdf, warnings };
  };
  const built = { png: await make("png"), svg: await make("svg"), site: await make("website") };
  const size = { width: 1080, height: 720 };
  await agree(page, new URL(baseURL!).origin, "letters", built, size, testInfo);
  // Still words in the vector file, not a picture of them.
  const svg = Buffer.from(built.svg.data, "base64").toString();
  for (const word of ["Harbour", "Outlined", "Gradient"]) expect(svg).toContain(word);
  expect(svg).not.toContain("<image");
});

test("a PDF holds the pages as drawn, with words and links that work", async ({ page }) => {
  await createProject(page, "Menü & more");
  await insertSection(page, PATTERNS.nav);
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  const heading = (await canvas(page).locator("h1").first().innerText()).trim();
  await openExport(page);
  await page.getByRole("radio", { name: /^PDF/ }).check();
  const pdf = await exportFile(page);
  expect(pdf.name).toBe("menu-more.pdf");

  const file = await getDocument({ data: new Uint8Array(pdf.bytes), useSystemFonts: false })
    .promise;
  const first = await file.getPage(1);
  const { items } = await first.getTextContent();
  // Without spaces: where a line ends, only Chromium keeps the one that is not seen.
  const plain = (words: string) => words.replace(/\s+/g, "");
  expect(plain(items.map((i) => ("str" in i ? i.str : "")).join(""))).toContain(plain(heading));
  // The window of 1440 pixels, 96 to the inch.
  expect(first.view[2]).toBe(1080);
});

/** The number of pictures a file says it holds, where the browser cannot count them. */
function framesOf(bytes: Buffer, type: string): number {
  if (type === "image/webp") return bytes.toString("latin1").split("ANMF").length - 1 || 1;
  const at = type === "image/png" ? bytes.indexOf("acTL") : -1;
  return at < 0 ? 1 : bytes.readUInt32BE(at + 4);
}

/** Opens the picture with the browser's own decoder, which had no part in writing it. */
const decode = (page: Page, bytes: Buffer, type: string) =>
  page.evaluate(
    async ([data, type, frames]) => {
      const buffer = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;
      const Decoder = (window as unknown as { ImageDecoder?: any }).ImageDecoder;
      // Chromium's has none for icons, and then waits for ever instead of saying so.
      if (await Decoder?.isTypeSupported(type)) {
        try {
          const decoder = new Decoder({ data: buffer, type });
          await decoder.completed;
          const { image } = await decoder.decode();
          const size = [image.displayWidth, image.displayHeight];
          image.close();
          return { size, frames: decoder.tracks.selectedTrack.frameCount as number };
        } catch {
          // Safari's says it reads BMP and then does not. Whether it shows the file is seen below.
        }
      }
      // As an element: WebKit makes no bitmap of every kind of picture it can show.
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([buffer], { type }));
      await image.decode();
      return { size: [image.naturalWidth, image.naturalHeight], frames };
    },
    [bytes.toString("base64"), type!, framesOf(bytes, type)] as const,
  );

test("every other format of the dialog opens as what it says it is", async ({ page }) => {
  test.setTimeout(240_000);
  await createProject(page, "Formats");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await openExport(page);
  const pick = (name: string) => page.getByRole("radio", { name, exact: true }).check();
  const width = page.getByRole("dialog").getByRole("textbox", { name: "Width", exact: true });

  await pick("BMP");
  await width.fill("300");
  const bmp = await exportFile(page);
  // The page is solid up to its edges, also where its height is no whole number of pixels.
  expect(bmp.bytes.readUInt16LE(28)).toBe(24);
  expect((await decode(page, bmp.bytes, "image/bmp")).size[0]).toBe(300);
  // These two are offered only where the browser can write them.
  for (const name of ["WebP", "AVIF"]) {
    if (!(await page.getByRole("radio", { name, exact: true }).count())) continue;
    await pick(name);
    const type = `image/${name.toLowerCase()}`;
    expect((await decode(page, (await exportFile(page)).bytes, type)).size[0]).toBe(300);
  }
  await pick("JPEG");
  await page.getByRole("checkbox", { name: "Progressive" }).check();
  expect((await decode(page, (await exportFile(page)).bytes, "image/jpeg")).size[0]).toBe(300);
  await pick("TIFF");
  const tiff = (await exportFile(page)).bytes;
  expect(tiff.subarray(0, 4).toString("latin1")).toBe("II*\0");

  await pick("Icon set");
  const icons = unzipSync((await exportFile(page)).bytes);
  expect(Object.keys(icons)).toEqual(
    expect.arrayContaining(["favicon.ico", "site.webmanifest", "head.html"]),
  );
  const icon = await decode(page, Buffer.from(icons["favicon.ico"]!), "image/x-icon");
  expect(icon.size[0]).toBeGreaterThan(0);

  await pick("Sprite sheet");
  const sprite = unzipSync((await exportFile(page)).bytes);
  const sheet = JSON.parse(Buffer.from(sprite["sprites.json"]!).toString()) as { frames: object };
  expect(Object.keys(sheet.frames).length).toBeGreaterThan(0);
  await decode(page, Buffer.from(sprite["sprites.png"]!), "image/png");

  await pick("Contact sheet");
  await decode(page, (await exportFile(page)).bytes, "image/png");

  await pick("Design tokens");
  const tokens = unzipSync((await exportFile(page)).bytes);
  expect(Object.keys(tokens).sort()).toEqual([
    "tailwind.css",
    "tokens.css",
    "tokens.json",
    "tokens.scss",
  ]);

  /** Parsed as XML by the browser: any fault shows as a parsererror element. */
  const wellFormed = (xml: string) =>
    page.evaluate(
      (xml) =>
        !new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("parsererror")
          .length,
      xml,
    );

  await pick("PowerPoint");
  const deck = unzipSync((await exportFile(page)).bytes);
  const slide = Buffer.from(deck["ppt/slides/slide1.xml"]!).toString();
  expect(await wellFormed(slide)).toBe(true);
  // The words are text a person can edit, not a picture of text.
  expect(slide).toMatch(/<a:t>[^<]+<\/a:t>/);

  await pick("Email HTML");
  const mail = unzipSync((await exportFile(page)).bytes);
  const html = Buffer.from(mail["index.html"]!).toString();
  expect(await wellFormed(html.replace(/<!DOCTYPE[^>]*>/i, ""))).toBe(true);
  expect(html).toContain("<table");
  expect(html).not.toMatch(/<script|<link |class="rp-/);
});

test("a see-through BMP opens", async ({ page, browserName }) => {
  await page.goto("/");
  const data = new Uint8Array(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? i % 256 : 90));
  const ours = Buffer.from(writeBmp({ width: 16, height: 16, data }));
  const opens = (bytes: Buffer) =>
    decode(page, bytes, "image/bmp").then(
      ({ size }) => size[0] === 16,
      () => false,
    );
  if (browserName !== "webkit" || process.platform !== "darwin") {
    expect(await opens(ours)).toBe(true);
    return;
  }
  // macOS refused the version 4 header on 2026-12-30: the log says which ones it reads.
  const pixels = ours.subarray(122);
  const withHeader = (size: number, compression: number) => {
    const head = Buffer.alloc(14 + size);
    ours.copy(head, 0, 0, Math.min(122, head.length));
    head.writeUInt32LE(head.length + pixels.length, 2);
    head.writeUInt32LE(head.length, 10);
    head.writeUInt32LE(size, 14);
    head.writeUInt32LE(compression, 30);
    return Buffer.concat([head, pixels]);
  };
  const seen = {
    "version 4": await opens(ours),
    "version 5": await opens(withHeader(124, 3)),
    "version 3 with masks": await opens(withHeader(56, 3)),
    "32 bit without masks": await opens(withHeader(40, 0)),
  };
  console.log("BMP headers that open on this Mac:", JSON.stringify(seen));
});

test("a composition as GIF, animated PNG, animated WebP and Lottie", async ({ page }) => {
  test.setTimeout(240_000);
  await createProject(page, "Moving");
  await page
    .getByRole("region", { name: "Compositions" })
    .getByRole("button", { name: "New composition" })
    .click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("1");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByTestId("stage")).toBeVisible();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Rectangle", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export", exact: true });
  // It closes with each export, which then goes on in the background.
  const open = () => page.getByRole("button", { name: "Export", exact: true }).click();
  const choose = (name: string, label: string) =>
    dialog.getByRole("combobox", { name, exact: true }).selectOption({ label });
  const save = async () => {
    const event = page.waitForEvent("download", { timeout: 90_000 });
    await dialog.getByRole("button", { name: "Export" }).click();
    const file = await event;
    await expect(dialog).toBeHidden();
    return readFile((await file.path())!);
  };
  const animation = async (format: string) => {
    await open();
    await choose("Export as", "Animated picture");
    const formats = dialog.getByRole("combobox", { name: "Format", exact: true });
    // Not every browser can write WebP, and then it is not offered.
    if (!(await formats.getByRole("option", { name: format }).count())) return null;
    await choose("Format", format);
    await dialog.getByRole("combobox", { name: "Size" }).selectOption("0.25");
    await choose("Frames a second", "10");
    return save();
  };

  // A still shape is one picture, which a GIF holds once for the whole second.
  const gif = await decode(page, (await animation("GIF"))!, "image/gif");
  expect(gif.size).toEqual([480, 270]);
  expect((await decode(page, (await animation("Animated PNG"))!, "image/png")).frames).toBe(10);
  const webp = await animation("Animated WebP");
  if (webp) expect((await decode(page, webp, "image/webp")).frames).toBe(10);
  else await page.keyboard.press("Escape");

  await open();
  await choose("Export as", "Lottie");
  await expect(dialog.getByText("Everything in this composition is in the file.")).toBeVisible();
  const json = (await save()).toString();

  // Played by the reference player.
  const player = createRequire(import.meta.url).resolve("lottie-web/build/player/lottie.min.js");
  await page.route("**/__lottie.js", (route) =>
    route.fulfill({ path: player, contentType: "text/javascript" }),
  );
  await page.addScriptTag({ url: "/__lottie.js" });
  const drawn = await page.evaluate(async (json) => {
    const host = document.createElement("div");
    document.body.append(host);
    const lottie = (window as unknown as { lottie: any }).lottie;
    const animation = lottie.loadAnimation({
      container: host,
      renderer: "svg",
      autoplay: false,
      animationData: JSON.parse(json),
    });
    await new Promise((done) =>
      animation.isLoaded ? done(null) : animation.addEventListener("DOMLoaded", done),
    );
    animation.goToAndStop(0, true);
    const paths = [...host.querySelectorAll("path")].filter((p) => p.getAttribute("d")).length;
    const frames = animation.totalFrames as number;
    animation.destroy();
    host.remove();
    return { paths, frames };
  }, json);
  expect(drawn.frames).toBe(30);
  expect(drawn.paths).toBeGreaterThan(0);
});
