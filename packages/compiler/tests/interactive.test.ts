import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, chromium, type Page } from "@playwright/test";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { runtimeModule } from "../scripts/runtime-module.ts";
import {
  type ExportFiles,
  exportModes,
  exportPageSvg,
  exportReact,
  exportSite,
  renderPage,
  toHtml,
  validateExport,
} from "../src/index.ts";
import { RUNTIME_SOURCE } from "../src/interactive/runtime.generated.ts";
import { apply } from "./fixture.ts";
import { DARK, interactiveDocument, MEMBER, op, THEME } from "./interactive-fixture.ts";

const here = dirname(fileURLToPath(import.meta.url));
const doc = interactiveDocument();
const site = exportSite(doc, { googleFonts: false, baseUrl: "https://shop.test" });
const html = site.files.get("index.html") as string;
const css = site.files.get("styles.css") as string;

describe("interactive pages", () => {
  it("the exported runtime is made from the one the preview runs", () => {
    const source = readFileSync(join(here, "../src/interactive/runtime.ts"), "utf8");
    expect(runtimeModule(source)).toContain(JSON.stringify(RUNTIME_SOURCE));
  });
  it("publishes overlays inside the pages that open them, not as pages", () => {
    expect(site.warnings).toEqual([]);
    expect(validateExport(site.files)).toEqual({ ok: true, problems: [] });
    expect([...site.files.keys()].sort()).toEqual([
      "about.html",
      "index.html",
      "interactions.js",
      "sitemap.xml",
      "styles.css",
    ]);
    expect(site.files.get("sitemap.xml")).not.toContain("menu");
    expect(html).toContain('<dialog class="ov" id="ov-p_menu0001" aria-label="Menu"');
    expect(html).toContain('id="ov-p_notice01"');
    expect(html).toMatch(/id="ov-p_notice01"[^>]*data-outside="off" data-escape="off"/);
    expect(site.files.get("about.html")).not.toContain("<dialog");
  });
  it("maps addresses inside actions as in links", () => {
    const linked = apply(doc, [
      op("node.setInteractions", {
        nodeId: "n_add000001",
        interactions: { click: [{ actions: [{ do: "go", href: "/about" }] }] },
      }),
    ]);
    expect(exportSite(linked).files.get("index.html")).toContain(
      "&quot;href&quot;:&quot;about.html&quot;",
    );
  });
  it("puts an element into a mode without new markup", () => {
    expect(css).toMatch(
      /\.r-n_panel0001\{--color-bg:#101010;--color-text:#fafafa;color:var\(--color-text\);/,
    );
    expect(html).toContain('<div class="r-n_panel0001">');
    const system = apply(doc, [op("modeGroup.update", { groupId: THEME, whenDark: DARK })]);
    expect(exportSite(system).files.get("styles.css")).toContain(
      "@media (prefers-color-scheme:dark){:root{--color-bg:#101010;",
    );
    expect(exportModes(doc)?.css).toContain(".theme-dark{\n--color-bg:#101010;");
  });
  it("pictures show the first state", () => {
    const still = renderPage(doc, doc.pageOrder[0] as string, { mode: "export" });
    const markup = toHtml(still.children);
    expect(markup).not.toMatch(/data-ix|data-show|Basket full/);
    expect(markup).toContain('<p class="r-n_count0001">0</p>');
    expect(still.overlays).toEqual([]);
  });
  it("SVG draws each part in its mode, with its swapped part", () => {
    const pageId = doc.pageOrder[0] as string;
    const board = apply(doc, [
      op("page.update", { pageId, artboard: { width: 400, height: 300 } }),
    ]);
    const box = { x: 0, y: 0, width: 100, height: 50 };
    const boxes = { n_main00001: box, n_panel0001: box, n_inside001: box, n_count0001: box };
    const result = exportPageSvg(board, pageId, { boxes });
    expect(result.ok && result.svg).toMatch(/fill="#101010"[\s\S]*fill="#fafafa"[^>]*>.*Night/i);
    expect(result.ok && result.svg).not.toContain("Basket full");
  });
  it("styles a swapped component before the place it goes to", () => {
    const at = (id: string) => css.indexOf(`.r-${id}{`);
    expect(at("n_star000001")).toBeGreaterThan(0);
    expect(css).toMatch(/\.r-n_star000001\{width:30px;height:30px;\}/);
    expect(html.match(/r-n_star000001/g)).toHaveLength(2);
  });
});

const browser: Browser | null = await chromium.launch().catch(() => null);
if (browser === null && process.env.CI) throw new Error("Chromium could not start");

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};
async function serve(read: (path: string) => string | Uint8Array | undefined) {
  const page = await (browser as Browser).newPage({ viewport: { width: 1000, height: 700 } });
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  await page.route("http://app.test/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(1) || "index.html";
    if (path === "favicon.ico") return route.fulfill({ status: 204 });
    const body = read(path);
    if (body === undefined) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: TYPES[extname(path)] ?? "application/octet-stream",
      body: Buffer.from(body),
    });
  });
  return { page, problems };
}
const focused = (page: Page) => page.evaluate("document.activeElement.textContent");
const colour = (page: Page, selector: string, what = "color") =>
  page.evaluate(`getComputedStyle(document.querySelector("${selector}"))["${what}"]`);

/** The same visit in both exports: only the addresses differ. */
async function visit(page: Page, about: RegExp) {
  await page.goto("http://app.test/");
  const menu = page.getByRole("dialog", { name: "Menu" });
  const notice = page.getByRole("dialog", { name: "Notice" });

  // Opens below its button, takes the focus, closes with Escape and gives the focus back.
  const open = page.getByRole("button", { name: "Menu" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => menu.isVisible()).toBe(true);
  expect(await focused(page)).toBe("About");
  const from = await open.boundingBox();
  const panel = await menu.locator(".ov-b").boundingBox();
  expect(panel?.y).toBeCloseTo((from?.y ?? 0) + (from?.height ?? 0) + 8, 0);
  expect(panel?.x).toBeCloseTo(from?.x ?? -1, 0);
  expect(panel?.width).toBe(240);
  await page.keyboard.press("Escape");
  await expect.poll(() => menu.isVisible()).toBe(false);
  expect(await focused(page)).toBe("Menu");

  // Closes with a click beside it, not with one inside.
  await open.click();
  await page.mouse.click((panel?.x ?? 0) + 200, (panel?.y ?? 0) + 5);
  expect(await menu.isVisible()).toBe(true);
  await page.mouse.click(900, 600);
  await expect.poll(() => menu.isVisible()).toBe(false);

  // Swaps; the notice only closes by its own button, and the focus returns to where it all began.
  await open.click();
  await menu.getByRole("button", { name: "Show notice" }).click();
  await expect.poll(() => notice.isVisible()).toBe(true);
  expect(await menu.isVisible()).toBe(false);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  expect(await notice.isVisible()).toBe(true);
  await notice.getByRole("button", { name: "Done" }).click();
  await expect.poll(() => notice.isVisible()).toBe(false);
  expect(await focused(page)).toBe("Menu");

  // The link is conditional: it says so below two, and leads on from there.
  await page.getByRole("link", { name: "Pay" }).click();
  await expect.poll(() => notice.isVisible()).toBe(true);
  await notice.getByRole("button", { name: "Done" }).click();
  const add = page.getByRole("button", { name: "Add" });
  const full = page.getByText("Basket full");
  expect(await full.isVisible()).toBe(false);
  await add.click();
  await add.click();
  expect(await page.locator(".r-n_count0001").textContent()).toBe("2");
  expect(await full.isVisible()).toBe(true);

  // Modes: the panel is dark from the start, the page after a click.
  expect(await colour(page, ".r-n_inside001")).toBe("rgb(250, 250, 250)");
  expect(await colour(page, "body", "backgroundColor")).toBe("rgb(255, 255, 255)");
  await page.getByRole("button", { name: "Dark" }).click();
  expect(await colour(page, "body", "backgroundColor")).toBe("rgb(16, 16, 16)");

  await page.getByRole("link", { name: "Pay" }).click();
  await expect.poll(() => page.url()).toMatch(about);
  // What was chosen stays on the next page.
  await expect.poll(() => page.locator(".r-n_total0001").textContent()).toBe("2");
  expect(await colour(page, "body", "backgroundColor")).toBe("rgb(16, 16, 16)");
}

describe.skipIf(browser === null)("in Chromium", { timeout: 90_000 }, () => {
  afterAll(() => browser?.close());

  it("the exported site", async () => {
    const { page, problems } = await serve((path) => site.files.get(path));
    await visit(page, /about\.html$/);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("the built React project", async () => {
    const source = join(here, "../node_modules/.cache/interactive-react");
    const files: ExportFiles = exportReact(doc, { googleFonts: false }).files;
    for (const [path, content] of files) {
      mkdirSync(dirname(join(source, path)), { recursive: true });
      writeFileSync(join(source, path), content);
    }
    expect(files.get("src/pages/HomePage.tsx")).toMatch(/instanceContent=\{\(\s*<Star /);
    await build({ root: source, base: "./", logLevel: "silent", configFile: false });
    const { page, problems } = await serve((path) => readFileSync(join(source, "dist", path)));
    await visit(page, /#\/about$/);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("redoes only what a changed variable touches", async () => {
    const extra = Array.from({ length: 400 }, (_, i) => ({
      type: "text",
      id: `n_many${String(i).padStart(6, "0")}`,
      props: { text: "-" },
      bind: { text: MEMBER },
    }));
    const large = apply(doc, [
      op("node.insert", { parentId: "n_panel0001", node: { type: "frame", children: extra } }),
    ]);
    const { files } = exportSite(large, { googleFonts: false });
    const { page } = await serve((path) => files.get(path));
    await page.goto("http://app.test/");
    const writes = await page.evaluate(`(async () => {
      let n = 0;
      const parse = JSON.parse;
      JSON.parse = (t) => (n++, parse(t));
      const seen = new MutationObserver((l) => (n += l.length));
      seen.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      document.querySelector(".r-n_add000001").click();
      await new Promise((r) => setTimeout(r));
      return n;
    })()`);
    // The rules of the button, and the one text that shows the count: not the 400 others.
    expect(writes).toBeLessThanOrEqual(3);
    await page.close();
  });

  it("works as plain links without scripts", async () => {
    const context = await (browser as Browser).newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.setContent(html.replace("</head>", `<style>${css}</style></head>`));
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(await page.getByRole("link", { name: "Pay" }).getAttribute("href")).toBe("about.html");
    await context.close();
  });
});
