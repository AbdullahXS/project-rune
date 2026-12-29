/**
 * Draws templates with the real compiler and the app's own fonts, to be looked at:
 *
 *   node packages/patterns/scripts/look.mjs <folder> <id or part of one> ... [--sizes] [--dark]
 *
 * Writes a PNG for each artboard and names what a glance misses: words that leave the sheet, are cut
 * off, or lie on other words. Needs `pnpm install` and a browser of Playwright.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { compilePageCss, googleFontsHref, renderPage, toHtml } from "@rune/compiler";
import { chromium } from "../../../apps/studio/node_modules/@playwright/test/index.mjs";
import { CATALOG, entrySizes } from "../src/catalog.ts";
import { createGraphicProject } from "../src/graphic/index.ts";
import { createFromTemplate } from "../src/index.ts";
import { createUiProject } from "../src/ui/index.ts";

const { values, positionals } = parseArgs({
  options: { sizes: { type: "boolean" }, dark: { type: "boolean" } },
  allowPositionals: true,
});
const [folder, ...wanted] = positionals;
if (!folder || !wanted.length) throw new Error("A folder and at least one template are needed");
const out = resolve(folder);
mkdirSync(out, { recursive: true });
const root = fileURLToPath(new URL("../../../", import.meta.url));
const fonts = JSON.parse(
  readFileSync(join(root, "apps/desktop/src-tauri/fonts/index.json"), "utf8"),
);

const css = (href) =>
  new URL(href).searchParams.getAll("family").flatMap((f) => {
    const [family, weights = "400"] = f.split(":wght@");
    return weights.split(";").map((w) => fonts[family]?.[w] ?? "");
  });

/** Runs in the page. */
function faults() {
  const found = [];
  const { innerWidth: W, innerHeight: H } = window;
  const words = [];
  for (const el of document.querySelectorAll("body *")) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    const text = el.textContent.trim().slice(0, 28);
    const size = Number.parseFloat(getComputedStyle(el).fontSize);
    const box = {
      l: Math.min(...rects.map((r) => r.left)),
      r: Math.max(...rects.map((r) => r.right)),
      // Letters, not the line around them.
      t: Math.min(...rects.map((r) => r.top + (r.height - size) / 2 + size * 0.12)),
      b: Math.max(...rects.map((r) => r.bottom - (r.height - size) / 2 - size * 0.12)),
    };
    if (box.l < -1 || box.r > W + 1 || box.t < -1 || box.b > H + 1)
      found.push(`leaves the sheet: ${text}`);
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflow === "visible") continue;
      const c = p.getBoundingClientRect();
      if (box.l < c.left - 1 || box.r > c.right + 1 || box.t < c.top - 1 || box.b > c.bottom + 1)
        found.push(`cut off: ${text}`);
    }
    words.push({ el, text, ...box });
  }
  for (let i = 0; i < words.length; i++)
    for (let k = i + 1; k < words.length; k++) {
      const [a, b] = [words[i], words[k]];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (w > 3 && h > 3) found.push(`on each other: ${a.text} / ${b.text}`);
    }
  return [...new Set(found)];
}

const browser = await chromium.launch();
const context = await browser.newContext();
await context.route("https://fonts.googleapis.com/**", (route) => {
  // In a sheet of its own the files are found beside it.
  const body = css(route.request().url())
    .join("")
    .replaceAll(/url\((?!https?:)([^)]+)\)/g, "url(https://app.fonts/$1)");
  return route.fulfill({ contentType: "text/css", body });
});
await context.route("https://app.fonts/**", (route) =>
  route.fulfill({
    path: join(root, "apps/desktop/src-tauri/fonts", new URL(route.request().url()).pathname),
    headers: { "access-control-allow-origin": "*", "content-type": "font/woff2" },
  }),
);
await context.route("https://fonts.gstatic.com/**", (route) => route.abort());
await context.route("https://app.pictures/**", (route) =>
  route.fulfill({
    path: join(root, "apps/studio/public/pictures", new URL(route.request().url()).pathname),
  }),
);
const page = await context.newPage();
const made = [];
for (const entry of CATALOG) {
  if (
    entry.seconds ||
    !wanted.some((w) => entry.id === w || (w.endsWith("*") && entry.id.startsWith(w.slice(0, -1))))
  )
    continue;
  const sizes = entry.sizes ? entrySizes(entry).slice(0, values.sizes ? 99 : 1) : [undefined];
  for (const size of sizes) {
    const options = { name: "Look", size, ...(values.dark && { mode: "dark" }) };
    let doc;
    try {
      doc =
        entry.kind === "graphic"
          ? createGraphicProject(entry.id, options)
          : entry.kind === "ui"
            ? createUiProject(entry.id, options)
            : createFromTemplate(entry.id, options);
    } catch (error) {
      console.log(`${entry.id}: ${error.message}`);
      continue;
    }
    const assetUrl = (id) => {
      const asset = doc.assets[id];
      return asset?.kind === "image" ? `https://app.pictures/${asset.from.id}.webp` : undefined;
    };
    for (const [i, pageId] of doc.pageOrder.entries()) {
      const board = doc.pages[pageId].artboard ?? { width: 1280, height: 800 };
      const shown = renderPage(doc, pageId, { mode: "canvas", assetUrl });
      const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${googleFontsHref(doc.dna)}"><style>${compilePageCss(doc, pageId, { mode: "canvas", assetUrl })}html{height:auto;overflow:hidden}body{min-height:0}</style></head><body class="${shown.className}">${toHtml(shown.children)}</body></html>`;
      await page.setViewportSize({ width: board.width, height: board.height });
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(async () => {
        await document.fonts.ready;
        // Pictures further down wait to be scrolled to.
        for (const img of document.images) img.loading = "eager";
        for (const img of document.images) {
          while (!img.complete) await new Promise((done) => setTimeout(done, 20));
          await img.decode().catch(() => undefined);
        }
        for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
      });
      const name = `${entry.id}${size && values.sizes ? `~${size.id}` : ""}~${i}`;
      const file = join(out, `${name}.png`);
      const long = !doc.pages[pageId].artboard;
      await page.screenshot({ path: file, fullPage: long });
      made.push({ name, file, width: board.width, height: board.height });
      const wrong = long ? [] : await page.evaluate(faults);
      console.log(
        `${name} ${board.width}×${board.height}${wrong.length ? `\n   ${wrong.join("\n   ")}` : ""}`,
      );
    }
  }
}
await browser.close();
writeFileSync(join(out, "made.json"), JSON.stringify(made));
