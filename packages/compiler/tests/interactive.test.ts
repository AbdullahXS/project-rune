import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, chromium, type Page } from "@playwright/test";
import { createDocument, sequentialIds } from "@rune/document";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { runtimeModule } from "../scripts/runtime-module.ts";
import {
  compileStylesheet,
  type ExportFiles,
  exportModes,
  exportPageSvg,
  exportReact,
  exportSite,
  renderPage,
  screenMove,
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

/** Three screens of an app that lead on by themselves, by hovering and with transitions. */
const push = { kind: "push", from: "right", duration: 400 };
const board = (artboard: unknown) => ({ artboard });
const screens = (() => {
  const base = createDocument({ name: "App", kind: "ui", ids: sequentialIds() });
  const first = base.pageOrder[0] as string;
  const root = base.pages[first]?.rootId as string;
  const button = (id: string, label: string, top: number, more = {}) => ({
    type: "button",
    id,
    props: { label },
    style: { base: { position: "absolute", left: 20, top, width: 120, height: 40 } },
    ...more,
  });
  const go = (href: string, transition?: unknown) => [
    { actions: [{ do: "go", href, ...(transition ? { transition } : {}) }] },
  ];
  return apply(base, [
    op("page.update", { pageId: first, ...board({ width: 390, height: 1600 }) }),
    op("page.add", {
      pageId: "p_welcome1",
      name: "Welcome",
      slug: "welcome",
      rootId: "n_welcome01",
      ...board({ width: 390, height: 844 }),
    }),
    op("page.add", { pageId: "p_detail01", name: "Detail", slug: "detail", rootId: "n_detail001" }),
    op("page.add", { pageId: "p_hint0001", name: "Hint", slug: "hint", rootId: "n_hint00001" }),
    op("page.setOverlay", { pageId: "p_hint0001", overlay: { position: "bottom", width: 200 } }),
    op("settings.update", {
      prototype: { startPageId: "p_welcome1", device: { width: 390, height: 844 } },
    }),
    // Elements of a frame lie on the sheet that fills it.
    op("node.insert", {
      parentId: root,
      node: {
        type: "section",
        id: "n_sheet00001",
        style: { base: { position: "relative", minHeight: 1600 } },
      },
    }),
    op("node.insert", {
      parentId: "n_sheet00001",
      node: button("n_more00001", "More", 100, { interactions: { click: go("/detail", push) } }),
    }),
    op("node.insert", {
      parentId: "n_sheet00001",
      node: button("n_hover0001", "Hint", 200, {
        interactions: {
          hover: [
            {
              actions: [
                {
                  do: "open",
                  pageId: "p_hint0001",
                  transition: { kind: "slide", from: "bottom", duration: 300 },
                },
              ],
            },
          ],
        },
      }),
    }),
    op("node.insert", {
      parentId: "n_sheet00001",
      node: button("n_bar000001", "Bar", 780, { stays: true }),
    }),
    op("node.insert", {
      parentId: "n_sheet00001",
      node: button("n_top000001", "Top", 10, { stays: true }),
    }),
    op("node.insert", {
      parentId: "n_sheet00001",
      node: button("n_foot00001", "Foot", 1540, { stays: true }),
    }),
    op("node.setInteractions", {
      nodeId: "n_welcome01",
      interactions: { delay: { after: 300, rules: go("/") } },
    }),
    op("node.insert", {
      parentId: "n_detail001",
      node: {
        type: "section",
        children: [
          {
            type: "button",
            props: { label: "Back" },
            interactions: { click: [{ actions: [{ do: "back" }] }] },
          },
        ],
      },
    }),
    op("node.insert", {
      parentId: "n_hint00001",
      node: { type: "section", children: [{ type: "text", props: { text: "Tip" } }] },
    }),
  ]);
})();

describe("a prototype", () => {
  const { files, warnings } = exportSite(screens, { googleFonts: false });
  const styles = files.get("styles.css") as string;
  it("begins with its starting screen", () => {
    expect(warnings).toEqual([]);
    expect([...files.keys()].filter((f) => f.endsWith(".html")).sort()).toEqual([
      "detail.html",
      "home.html",
      "index.html",
    ]);
    expect(files.get("index.html")).toContain("<title>Welcome – App</title>");
    // Its delay leads to the page at "/", which has another name now.
    expect(files.get("index.html")).toContain("&quot;href&quot;:&quot;home.html&quot;");
  });
  it("prepares transitions on every page, before it is drawn", () => {
    for (const name of ["index.html", "home.html", "detail.html"]) {
      expect(files.get(name)).toContain('<script src="interactions.js"></script>');
    }
    expect(styles).toContain("@view-transition{navigation:auto}");
    expect(css).not.toContain("@view-transition");
  });
  it("keeps parts in place, and only where something can scroll", () => {
    expect(styles).toMatch(/\.r-n_top000001\{position:fixed;left:[^;]+;width:120px;top:10px;/);
    // On the first screen of the device, and at the end of the page.
    expect(styles).toMatch(/\.r-n_bar000001\{position:fixed;[^}]*top:calc\(100% - 64px\);/);
    expect(styles).toMatch(/\.r-n_foot00001\{position:fixed;[^}]*top:calc\(100% - 60px\);/);
    const still = compileStylesheet(screens, [screens.pageOrder[0] as string], { mode: "canvas" });
    expect(still).not.toContain("position:fixed");
  });
  it("mirrors a move on the way back", () => {
    const slide = { kind: "slide", from: "bottom", duration: 200 } as const;
    expect(screenMove(slide).next[0]).toEqual({ translate: "0 100%" });
    expect(screenMove(slide, true)).toMatchObject({ lastOnTop: true });
    expect(screenMove(slide, true).last[1]).toEqual({ translate: "0 100%" });
    expect(screenMove({ kind: "push", duration: 1 }).last[1]).toEqual({ translate: "-100% 0" });
    expect(screenMove({ kind: "push", duration: 1 }, true).last[1]).toEqual({
      translate: "100% 0",
    });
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
  afterAll(() => browser?.close(), 60_000);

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

  /** A visit to the prototype, in both exports. */
  const walk = async (page: Page, home: RegExp, detail: RegExp) => {
    await page.setViewportSize({ width: 600, height: 700 });
    await page.goto("http://app.test/");
    // Leads on by itself.
    await expect.poll(() => page.url()).toMatch(home);
    const at = async (name: string) => page.getByRole("button", { name }).boundingBox();
    expect(await at("Top")).toMatchObject({ x: 125, y: 10 });
    expect((await at("Bar"))?.y).toBe(636);
    await page.mouse.move(300, 400);
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.evaluate("scrollY")).toBe(500);
    expect((await at("Top"))?.y).toBe(10);
    expect((await at("Bar"))?.y).toBe(636);
    await page.evaluate("scrollTo(0, 0)");

    // Opens by hovering, slides in from below the window, and out again.
    const hint = page.getByRole("dialog", { name: "Hint" });
    const trigger = page.getByRole("button", { name: "Hint" });
    // Not `hover()`: that waits until nothing covers the button, and the sheet does at once.
    const button = (await trigger.boundingBox()) as { x: number; y: number };
    await page.mouse.move(button.x + 20, button.y + 20, { steps: 4 });
    await expect.poll(() => hint.isVisible()).toBe(true);
    const moves = "document.getAnimations().filter((a) => !(a instanceof CSSTransition)).length";
    expect(await page.evaluate(moves)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(moves)).toBe(0);
    await page.keyboard.press("Escape");
    expect(await hint.isVisible()).toBe(true);
    await expect.poll(() => hint.isVisible()).toBe(false);
    // The pointer still rests on it, which is no reason to open it again.
    await page.waitForTimeout(200);
    expect(await hint.isVisible()).toBe(false);
    await page.mouse.move(500, 650);
    // The same with a key.
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => hint.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(() => hint.isVisible()).toBe(false);

    await page.evaluate(`addEventListener("pageswap", (e) => {
      sessionStorage.setItem("swapped", String(Boolean(e.viewTransition)));
    })`);
    await page.getByRole("button", { name: "More" }).click();
    await expect.poll(() => page.url()).toMatch(detail);
  };
  const pseudo = `document.getAnimations().map((a) => a.effect.pseudoElement).filter(Boolean).sort()`;
  /** Whether the pictures of both pages lie over the page. An ended animation is no sign of that. */
  const moving = `document.documentElement.matches(":active-view-transition")`;

  it("the prototype as a site moves both pages, there and back", async () => {
    const { files } = exportSite(screens, { googleFonts: false });
    const { page, problems } = await serve((path) => files.get(path));
    await walk(page, /home\.html$/, /detail\.html$/);
    const both = ["::view-transition-new(root)", "::view-transition-old(root)"];
    await expect.poll(() => page.evaluate(pseudo)).toEqual(both);
    await expect.poll(() => page.evaluate(moving)).toBe(false);
    await page.getByRole("button", { name: "Back" }).click();
    await expect.poll(() => page.url()).toMatch(/home\.html$/);
    await expect.poll(() => page.evaluate(pseudo)).toEqual(both);
    await expect.poll(() => page.evaluate(moving)).toBe(false);
    // The browser's own way back has no transition.
    await page.goForward();
    await expect.poll(() => page.url()).toMatch(/detail\.html$/);
    expect(await page.evaluate(moving)).toBe(false);
    expect(await page.evaluate(pseudo)).toEqual([]);
    // Nor has anything for a person who asked for less movement.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("http://app.test/home.html");
    await page.getByRole("button", { name: "More" }).click();
    await expect.poll(() => page.url()).toMatch(/detail\.html$/);
    expect(await page.evaluate(moving)).toBe(false);
    expect(await page.evaluate(pseudo)).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("a page never stays under the pictures of a transition", async () => {
    const { files } = exportSite(screens, { googleFonts: false });
    const { page, problems } = await serve((path) => files.get(path));
    const more = page.getByRole("button", { name: "More" });
    await page.goto("http://app.test/home.html");

    // Movements that are held up, as in a tab nobody looks at, report no end.
    await page.addInitScript(`addEventListener("pagereveal", (e) => {
      if (sessionStorage.hold) e.viewTransition?.ready.then(() => requestAnimationFrame(() => {
        for (const a of document.getAnimations()) a.pause();
        window.held = document.getAnimations().length;
      }));
    })`);
    await page.evaluate("sessionStorage.hold = 1");
    await more.click();
    await expect.poll(() => page.url()).toMatch(/detail\.html$/);
    await expect.poll(() => page.evaluate("window.held")).toBe(2);
    await expect.poll(() => page.evaluate(moving)).toBe(false);
    await page.evaluate("delete sessionStorage.hold");

    // Back in the middle of the way.
    await page.goto("http://app.test/home.html");
    await more.click();
    await expect.poll(() => page.url()).toMatch(/detail\.html$/);
    await page.evaluate("history.back()");
    await expect.poll(() => page.url()).toMatch(/home\.html$/);
    await expect.poll(() => page.evaluate(moving)).toBe(false);

    // Two clicks for one, and the page can be used at once afterwards.
    await more.dblclick();
    await expect.poll(() => page.url()).toMatch(/detail\.html$/);
    await expect.poll(() => page.evaluate(moving)).toBe(false);
    await page.getByRole("button", { name: "Back" }).click();
    await expect.poll(() => page.url()).toMatch(/home\.html$/);

    // A sheet whose way out is held up closes too, and so does one whose movement is taken away.
    const hint = page.getByRole("dialog", { name: "Hint" });
    const trigger = page.getByRole("button", { name: "Hint" });
    for (const stop of ["pause", "cancel"]) {
      await trigger.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => hint.isVisible()).toBe(true);
      await page.keyboard.press("Escape");
      await page.evaluate(`document.getAnimations().forEach((a) => a.${stop}())`);
      await expect.poll(() => hint.isVisible()).toBe(false);
    }
    expect(problems).toEqual([]);
    await page.close();
  });

  it("the prototype as a React project", async () => {
    const source = join(here, "../node_modules/.cache/prototype-react");
    for (const [path, content] of exportReact(screens, { googleFonts: false }).files) {
      mkdirSync(dirname(join(source, path)), { recursive: true });
      writeFileSync(join(source, path), content);
    }
    await build({ root: source, base: "./", logLevel: "silent", configFile: false });
    const { page, problems } = await serve((path) => readFileSync(join(source, "dist", path)));
    await walk(page, /#\/home$/, /#\/detail$/);
    await expect.poll(() => page.evaluate(pseudo)).toHaveLength(2);
    await expect.poll(() => page.evaluate(moving)).toBe(false);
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
