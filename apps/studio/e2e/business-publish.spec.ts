/**
 * Publishing against the real backend and the real publishing server, which is a second origin
 * (sites.localhost:8040, see business-backend.py). Nothing leaves this machine.
 */
import { expect, type Page, test } from "@playwright/test";
import { commit, type Operation, sayings, sayOps } from "@rune/document";
import { SITES } from "./business-ports.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";
import { importProject } from "./import-project.ts";
import { ARABIC, bakery, GERMAN } from "./languages-design.ts";
import { openPrototype, PHONE, walkThrough } from "./prototype-app.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `p${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";
// The name becomes the page's title; the words become a heading. (The canvas itself already strips
// anything shaped like a tag from typed text; the server's own refusals are in test_publishing.py.)
const HOSTILE_NAME = "</title><script>window.pwned=1</script>";
const HOSTILE = `1 < 2 & "quotes" onerror=window.pwned=1 //`;

async function signUp(page: Page, email: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill("Pat Publisher");
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

async function openPublish(page: Page) {
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Publish…" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish" });
  const upload = dialog.getByRole("button", { name: "Upload to cloud" });
  await expect(upload.or(dialog.getByRole("textbox", { name: "Address" }))).toBeVisible({
    timeout: 30_000,
  });
  if (await upload.isVisible()) await upload.click();
  await expect(dialog.getByRole("textbox", { name: "Address" })).toBeVisible({ timeout: 30_000 });
  return dialog;
}

/** A visitor with nothing of Studio's: its own browser context, and every complaint collected. */
async function visitor(page: Page) {
  const context = await page.context().browser()!.newContext();
  const visit = await context.newPage();
  const problems: string[] = [];
  visit.on("pageerror", (e) => problems.push(e.message));
  visit.on("dialog", (d) => problems.push(`dialog ${d.message()}`));
  visit.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
  });
  const requests: string[] = [];
  const missing: string[] = [];
  visit.on("request", (r) => requests.push(r.url()));
  visit.on("response", (r) => r.status() >= 400 && missing.push(r.url()));
  return { context, visit, problems, requests, missing };
}

test("publish a website, protect it, publish again, restore and unpublish", async ({ page }) => {
  await signUp(page, `pat-${run}@example.com`);
  await createProject(page, HOSTILE_NAME);
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1").first();
  await heading.dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type(HOSTILE);
  await page.keyboard.press("Escape");
  await expect(heading).toHaveText(HOSTILE);
  await waitSaved(page);

  const address = `${SITES}/site-${run}/`;
  const dialog = await openPublish(page);
  await dialog.getByRole("textbox", { name: "Address" }).fill(`site-${run}`);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Published · ", { timeout: 60_000 });
  await expect(dialog.getByRole("status")).toContainText("Pat Publisher");
  await expect(dialog.getByRole("link", { name: address })).toBeVisible();

  const { context, visit, problems, requests, missing } = await visitor(page);
  const response = await visit.goto(address);
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("script-src 'self'");
  expect(headers["x-robots-tag"]).toContain("noindex");
  // The script written as text is text: it neither runs nor becomes an element.
  await expect(visit.locator("h1")).toHaveText(HOSTILE);
  await expect(visit).toHaveTitle(HOSTILE_NAME);
  await expect(visit.locator("body script, head script:not([src])")).toHaveCount(0);
  expect(await visit.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
  // What the export check asks of a website: styled, every file there, no editor leftovers.
  expect(await visit.locator("h1").evaluate((el) => getComputedStyle(el).textAlign)).toBe("center");
  expect(await visit.content()).not.toContain("data-rune-");
  await visit.waitForLoadState("networkidle");
  // Every file the page names is there. (The browser asks for a favicon of its own accord.)
  expect(missing.filter((u) => !u.endsWith("/favicon.ico"))).toEqual([]);
  // Nothing comes from anywhere but the site itself: no tracking, and no way back to Studio.
  expect(requests.filter((u) => !u.startsWith(SITES) && !u.startsWith("data:"))).toEqual([]);
  expect(problems).toEqual([]);

  // A password closes it at once.
  await dialog.getByLabel("Password").fill("open sesame");
  await dialog.getByRole("button", { name: "Publish again" }).click();
  await expect(dialog.getByRole("button", { name: "Remove password" })).toBeVisible({
    timeout: 60_000,
  });
  await visit.goto(address);
  await expect(visit.locator("h1")).toHaveText("Password");
  await visit.getByLabel("Password").fill("wrong guess");
  await visit.getByRole("button", { name: "Open" }).click();
  await expect(visit.getByRole("alert")).toHaveText("That password is not correct");
  await visit.getByLabel("Password").fill("open sesame");
  await visit.getByRole("button", { name: "Open" }).click();
  await expect(visit.locator("h1")).toHaveText(HOSTILE);
  await dialog.getByRole("button", { name: "Remove password" }).click();
  await expect(dialog.getByRole("button", { name: "Remove password" })).toBeHidden();

  await dialog.getByRole("button", { name: "Restore version 1" }).click();
  await expect(dialog.getByRole("button", { name: "Restore version 2" })).toBeVisible();

  await dialog.getByRole("button", { name: "Unpublish" }).click();
  await dialog.getByRole("button", { name: "Confirm unpublish" }).click();
  await expect(dialog.getByRole("status")).toContainText("Not published · ");
  const gone = await visit.goto(address);
  expect(gone!.status()).toBe(404);
  await context.close();
});

test("an interactive prototype clicks through at its address", async ({ page }) => {
  await signUp(page, `proto-${run}@example.com`);
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("App");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

  // As in prototype.spec.ts: a second screen, and a button linked to it.
  const first = await page.locator(".canvas-frame-box").first().getAttribute("data-frame");
  await page.getByRole("button", { name: "New frame" }).click();
  await page.getByRole("button", { name: "Zoom to fit" }).click();
  await page.getByRole("button", { name: `Frame ${first}` }).click();
  await page.keyboard.press("Escape");
  const home = page.frameLocator(`.canvas-frame-box[data-frame="${first}"] iframe`);
  await page.keyboard.press("b");
  await home.locator("section").click({ position: { x: 80, y: 200 } });
  await expect(canvas(page).locator("button")).toHaveCount(1);
  await page.getByRole("button", { name: "Prototype links" }).click();
  await canvas(page).locator("button").click();
  const handle = (await page.getByTestId("connector-handle").boundingBox())!;
  const other = (await page.locator(".canvas-frame-box").nth(1).boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(other.x + other.width / 2, other.y + other.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("connector")).toHaveCount(1);
  await waitSaved(page);

  const dialog = await openPublish(page);
  await dialog.getByRole("textbox", { name: "Address" }).fill(`app-${run}`);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Published · ", { timeout: 60_000 });

  const { context, visit, problems } = await visitor(page);
  await visit.goto(`${SITES}/app-${run}/`);
  const start = visit.url();
  await visit.locator("a, button, [data-ix]").first().click();
  await expect(visit).not.toHaveURL(start);
  await expect(visit.locator("body")).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test("a prototype moves, scrolls and answers at its address as in the preview", async ({
  page,
}) => {
  await signUp(page, `walk-${run}@example.com`);
  await openPrototype(page, true);
  await waitSaved(page);
  const dialog = await openPublish(page);
  await dialog.getByRole("textbox", { name: "Address" }).fill(`walk-${run}`);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Published · ", { timeout: 60_000 });

  const { context, visit, problems, missing } = await visitor(page);
  await visit.setViewportSize(PHONE);
  // How long the transition of the page is that has just come in, or 0 without one.
  await visit.addInitScript(() => {
    const w = window as { move?: Promise<number> };
    w.move = new Promise((done) => {
      addEventListener("pagereveal", (e) => {
        const running = (e as Event & { viewTransition?: ViewTransition | null }).viewTransition;
        if (!running) return done(0);
        const read = () =>
          Math.max(
            0,
            ...document
              .getAnimations()
              .filter((a) =>
                (a.effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition"),
              )
              .map((a) => Number(a.effect?.getTiming().duration)),
          );
        // Skipped for whoever wants less movement: then it is never ready.
        running.ready.then(() => requestAnimationFrame(() => done(read()))).catch(() => done(0));
      });
    });
  });
  await visit.goto(`${SITES}/walk-${run}/`);
  await walkThrough({
    page: visit,
    screen: visit,
    scrolled: () => visit.evaluate(() => scrollY),
    moved: () => visit.evaluate(() => (window as { move?: Promise<number> }).move ?? 0),
    shot: (name) => visit.screenshot({ path: `../../.tmp/look/walk-site-${name}.png` }),
  });
  expect(missing.filter((u) => !u.endsWith("/favicon.ico"))).toEqual([]);
  expect(problems).toEqual([]);
  await context.close();
});

test("a page in three languages is read at its address, each the right way round", async ({
  page,
}) => {
  await signUp(page, `tongues-${run}@example.com`);
  let doc = bakery();
  const change = (ops: Operation[]) => {
    const made = commit(doc, ops, { actor: "user" });
    if (!made.ok) throw new Error(made.error.message);
    doc = made.doc;
  };
  for (const [lang, words] of Object.entries({ de: GERMAN, ar: ARABIC })) {
    change([{ type: "language.set", params: { lang } } as Operation]);
    const said = sayings(doc, lang).map(
      (s) => [s.key, { text: words[s.text as keyof typeof words] }] as const,
    );
    change(sayOps(doc, lang, new Map(said)));
  }
  await importProject(page, doc);
  await expect(canvas(page).locator("h1")).toHaveText("Fresh bread");
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Languages…" }).click();
  const languages = page.getByRole("dialog", { name: "Languages" });
  await languages.getByRole("button", { name: "Add links for visitors" }).click();
  await languages.getByRole("button", { name: "Close" }).click();
  await waitSaved(page);

  const dialog = await openPublish(page);
  await dialog.getByRole("textbox", { name: "Address" }).fill(`tongues-${run}`);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Published · ", { timeout: 60_000 });

  const { context, visit, problems, missing } = await visitor(page);
  await visit.setViewportSize({ width: 900, height: 640 });
  await visit.goto(`${SITES}/tongues-${run}/`);
  await expect(visit.locator("h1")).toHaveText("Fresh bread");
  await expect(visit.getByText("€1,200.50, March 14, 2027")).toBeVisible();
  await visit.screenshot({ path: "../../.tmp/look/site-en.png" });
  await visit.getByRole("link", { name: "Deutsch" }).click();
  await expect(visit.locator("h1")).toHaveText(GERMAN["Fresh bread"]);
  await expect(visit.locator("html")).toHaveAttribute("lang", "de");
  await visit.screenshot({ path: "../../.tmp/look/site-de.png" });
  await visit.getByRole("link", { name: "العربية" }).click();
  await expect(visit.locator("h1")).toHaveText(ARABIC["Fresh bread"]);
  await expect(visit.locator("html")).toHaveAttribute("dir", "rtl");
  // It starts at the right edge.
  const box = (await visit.locator("h1").boundingBox())!;
  expect(box.x + box.width).toBeGreaterThan(800);
  await visit.screenshot({ path: "../../.tmp/look/site-ar.png" });
  await visit.getByRole("link", { name: "English" }).click();
  await expect(visit.locator("h1")).toHaveText("Fresh bread");
  expect(missing.filter((u) => !u.endsWith("/favicon.ico"))).toEqual([]);
  expect(problems).toEqual([]);
  await context.close();
});
