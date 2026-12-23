import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Browser, chromium, type Page } from "@playwright/test";
import { commit, type Operation, type RuneDocument, sequentialIds } from "@rune/document";
import { createFromTemplate } from "@rune/patterns";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ExportFiles, exportReact, exportSite } from "../src/index.ts";

// Real-browser checks of exported sites. Skipped when Playwright's Chromium is not installed
// (`pnpm --filter @rune/compiler exec playwright install chromium`).
const browser: Browser | null = await chromium.launch().catch(() => null);
const out = join(dirname(fileURLToPath(import.meta.url)), "../node_modules/.cache/browser");
const WIDTHS = [1440, 834, 390];

// A 4×3 blue PNG, so that images really load.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGNQSzmAiRgI8QGxkBwhXIHzCgAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

/** A shipped template plus pictures, motion, an in-page link and a cross-page anchor link. */
function site(): {
  doc: RuneDocument;
  assets: Map<string, { bytes: Uint8Array; fileName: string }>;
} {
  const base = createFromTemplate("saas-product", {
    name: "Browser check",
    ids: sequentialIds(),
    now: "2026-01-01T00:00:00.000Z",
  });
  const nodesOf = (pageIndex: number) => {
    const out: RuneDocument["nodes"][string][] = [];
    const visit = (id: string) => {
      const node = base.nodes[id];
      if (!node) return;
      out.push(node);
      node.children.forEach(visit);
    };
    visit(base.pages[base.pageOrder[pageIndex] as string]?.rootId as string);
    return out;
  };
  const home = nodesOf(0);
  const pricing = nodesOf(1);
  const sections = home.filter((n) => n.type === "section");
  const link = home.find((n) => n.type === "link");
  const button = home.find((n) => n.type === "button");
  const ops: Operation[] = [
    {
      type: "asset.add",
      params: {
        asset: {
          id: "a_photo0000001",
          kind: "image",
          name: "Photo",
          origin: "upload",
          storage: {
            key: "k/p.png",
            mime: "image/png",
            bytes: PNG.length,
            width: 1200,
            height: 900,
            sha256: "0".repeat(64),
          },
        },
      },
    },
    ...home
      .filter((n) => n.type === "image")
      .map((n) => ({
        type: "node.updateProps",
        params: { nodeId: n.id, props: { assetId: "a_photo0000001" } },
      })),
    ...home
      .filter((n) => n.type === "heading")
      .map((n, i) => ({
        type: "node.updateMotion",
        params: {
          nodeId: n.id,
          motion: {
            entrance: { preset: i % 2 ? "slide-left" : "rise" },
            ...(i === 0 && { scroll: { preset: "parallax", intensity: 0.3 } }),
          },
        },
      })),
    { type: "node.setAnchor", params: { nodeId: sections.at(-2)?.id, anchor: "start" } },
    {
      type: "node.setAnchor",
      params: { nodeId: pricing.filter((n) => n.type === "section").at(-2)?.id, anchor: "plans" },
    },
    { type: "node.updateProps", params: { nodeId: link?.id, props: { href: "#start" } } },
    { type: "node.updateProps", params: { nodeId: button?.id, props: { href: "/pricing#plans" } } },
  ];
  const result = commit(base, ops, { actor: "user" });
  if (!result.ok) throw new Error(result.error.message);
  return {
    doc: result.doc,
    assets: new Map([["a_photo0000001", { bytes: PNG, fileName: "photo.png" }]]),
  };
}

function write(dir: string, files: ExportFiles) {
  rmSync(dir, { recursive: true, force: true });
  for (const [path, content] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

/** Collects console errors, page errors and failed or missing requests. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`failed: ${r.url()}`));
  page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`));
  return problems;
}

const overflow = (page: Page) =>
  page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");

/** Text elements that a reader could not see. */
const invisible = (page: Page) =>
  page.evaluate(`[...document.querySelectorAll("h1,h2,h3,p,a,button")].filter((el) => {
    let opacity = 1;
    for (let n = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    const box = el.getBoundingClientRect();
    return opacity < 0.99 || box.width === 0 || getComputedStyle(el).visibility !== "visible";
  }).map((el) => el.textContent)`);

/** Scroll through the page so that every entrance has been triggered and has finished. */
async function reveal(page: Page) {
  await page.evaluate(`(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 300) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 30));
    }
    await new Promise((r) => setTimeout(r, 900));
    scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 100));
  })()`);
}

const topOf = (page: Page, id: string) =>
  page.evaluate(
    `({ top: document.getElementById("${id}").getBoundingClientRect().top, atEnd: scrollY + innerHeight >= document.body.scrollHeight - 2 })`,
  ) as Promise<{ top: number; atEnd: boolean }>;

async function expectScrolledTo(page: Page, id: string) {
  await expect
    .poll(async () => {
      const { top, atEnd } = await topOf(page, id);
      return Math.abs(top) < 5 || (atEnd && top >= 0);
    })
    .toBe(true);
}

if (browser === null) {
  const reason = "Chromium could not start, so the exported-site checks did not run";
  if (process.env.CI) throw new Error(reason);
  console.warn(reason);
}
describe.skipIf(browser === null)("exported site in Chromium", { timeout: 90_000 }, () => {
  const { doc, assets } = site();
  const dir = join(out, "site");
  const url = (name: string) => pathToFileURL(join(dir, name)).href;

  beforeAll(() => write(dir, exportSite(doc, { assets, googleFonts: false }).files));
  afterAll(() => browser?.close());

  it.each(WIDTHS)("works from file:// at %ipx", async (width) => {
    const context = await (browser as Browser).newContext({ viewport: { width, height: 800 } });
    const page = await context.newPage();
    const problems = watch(page);
    for (const name of ["index.html", "pricing.html", "contact.html"]) {
      await page.goto(url(name));
      await reveal(page);
      expect(await overflow(page), name).toBe(0);
      expect(await invisible(page), name).toEqual([]);
      await page.screenshot({ path: join(out, `${name}-${width}.png`), fullPage: true });
    }
    expect(problems).toEqual([]);
    await context.close();
  });

  it("shows everything without JavaScript and with reduced motion", async () => {
    for (const options of [{ javaScriptEnabled: false }, { reducedMotion: "reduce" as const }]) {
      const context = await (browser as Browser).newContext(options);
      const page = await context.newPage();
      await page.goto(url("index.html"));
      expect(await invisible(page), JSON.stringify(options)).toEqual([]);
      await context.close();
    }
  });

  it("scrolls to in-page and cross-page anchors", async () => {
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 500 } });
    await page.goto(url("index.html"));
    await page.click('a[href="#start"]');
    await expectScrolledTo(page, "start");
    await page.goto(url("index.html"));
    await page.click('a[href="pricing.html#plans"]');
    await expectScrolledTo(page, "plans");
    await page.close();
  });

  it("routes the built React export without swallowing anchors", async () => {
    const source = join(out, "react");
    write(source, exportReact(doc, { assets, googleFonts: false }).files);
    await build({ root: source, base: "./", logLevel: "silent", configFile: false });
    const page = await (browser as Browser).newPage({ viewport: { width: 1440, height: 500 } });
    const problems = watch(page);
    const types: Record<string, string> = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".png": "image/png",
    };
    await page.route("http://app.test/**", (route) => {
      const path = new URL(route.request().url()).pathname.slice(1) || "index.html";
      if (path === "favicon.ico") return route.fulfill({ status: 204 });
      return route.fulfill({
        contentType: types[extname(path)] ?? "application/octet-stream",
        body: readFileSync(join(source, "dist", path)),
      });
    });
    await page.goto("http://app.test/");
    await page.click('a[href="#start"]');
    await expectScrolledTo(page, "start");
    await expect.poll(() => page.url()).toBe("http://app.test/#/#start");
    await page.goto("http://app.test/");
    await page.click('a[href="#/pricing#plans"]');
    await expectScrolledTo(page, "plans");
    await expect.poll(() => page.title()).toContain("Pricing");
    // A reload on a plain anchor still lands on the page that has it.
    await page.goto("about:blank");
    await page.goto("http://app.test/#plans");
    await expectScrolledTo(page, "plans");
    await reveal(page);
    expect(await invisible(page)).toEqual([]);
    await page.screenshot({ path: join(out, "react-pricing.png"), fullPage: true });
    expect(problems).toEqual([]);
    await page.close();
  });
});
