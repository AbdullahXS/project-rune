/**
 * Starts the built Windows app and proves it shows Rune, then makes a project, restarts and finds it again,
 * opens a `.rune` file the way Explorer does (app closed, and app already open), repairs a damaged project and
 * uses the workspace on this computer.
 *
 *   pnpm --filter @rune/desktop check:app            (after desktop:build)
 *
 * It uses the app's real folder, so it refuses to run once that folder holds a library.
 * With --look it only opens the app and takes a picture, which is safe at any time.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, createApp, data, exe, expect, PORT, root } from "./app-window.mjs";

const { createDocument } = await import("../../../packages/document/src/index.ts");
const { packRune } = await import("../../studio/src/features/rune-file.ts");
const work = join(root, ".tmp/desktop-check");
const library = join(data, "library");
const look = process.argv.includes("--look");

if (!look && (existsSync(library) || existsSync(join(data, "service")))) {
  console.error(`${data} is in use. This check only runs where Rune has no projects; use --look.`);
  process.exit(1);
}
const hadData = existsSync(data);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const { open, errors, environment } = createApp(exe, work);

let current;
try {
  current = await open();
  const { page } = current;
  await page.screenshot({ path: join(work, "1-projects.png") });
  if (!look) {
    await page
      .getByRole("button", { name: /^New project/ })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name" }).fill("Desktop check");
    await page.screenshot({ path: join(work, "2-new.png") });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("button", { name: "Insert", exact: true })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await page.screenshot({ path: join(work, "3-editor.png") });
    await current.close();

    current = await open();
    const again = current.page;
    if (!/#\/p\//.test(again.url())) {
      await again
        .getByRole("button", { name: /Desktop check/ })
        .first()
        .click();
    }
    await expect(again.locator(".project-title")).toHaveText("Desktop check");
    await again.screenshot({ path: join(work, "4-reopened.png") });

    // A change made in the moment the window closes is there the next time.
    const heading = (page) => page.frameLocator('iframe[title="Page preview"]').locator("h1");
    await again.getByRole("button", { name: "Insert", exact: true }).click();
    await again.getByRole("menuitem", { name: /^Hero, centered/ }).click();
    await expect(heading(again)).toBeVisible();
    await current.closeWindow();
    current = await open();
    if (!/#\/p\//.test(current.page.url())) {
      await current.page
        .getByRole("button", { name: /Desktop check/ })
        .first()
        .click();
    }
    await expect(heading(current.page)).toBeVisible();
    console.log("a change made while closing was kept");

    // The panels in a window of their own: the same project, and nothing of its own to lose.
    const front = current.page;
    await front.getByRole("menuitem", { name: "Window", exact: true }).click();
    await front.getByRole("menuitem", { name: "Second window" }).click();
    await front
      .getByRole("menu", { name: "Second window" })
      .getByRole("menuitemcheckbox", { name: "Layers" })
      .click();
    const made = async () => {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      return list.filter((t) => t.type === "page" && t.url === "about:blank").length;
    };
    await expect.poll(made).toBe(1);
    // The connection made at the start is not told of a window made later; a new one is, once the
    // window is ready.
    let link;
    let side;
    for (let tries = 0; !side && tries < 20; tries += 1) {
      await link?.close();
      await front.waitForTimeout(500);
      link = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
      side = link
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url() === "about:blank");
    }
    if (!side) throw new Error("The second window cannot be reached");
    await expect(side.getByRole("complementary", { name: "Pages and layers" })).toBeVisible();
    await expect(front.getByRole("complementary", { name: "Pages and layers" })).toHaveCount(0);
    await side.screenshot({ path: join(work, "4b-second-window.png") });
    await side.getByRole("button", { name: "Bring back" }).click();
    await expect.poll(made).toBe(0);
    await link.close();
    await expect(front.getByRole("complementary", { name: "Pages and layers" })).toBeVisible();
    console.log("panels move to a second window and back");
    await current.close();

    const rune = async (name) => {
      const file = join(work, `${name}.rune`);
      const packed = await packRune(createDocument({ name }));
      writeFileSync(file, Buffer.from(await packed.arrayBuffer()));
      return file;
    };
    current = await open(await rune("From Explorer"));
    const third = current.page;
    await expect(third.locator(".project-title")).toHaveText("From Explorer");
    spawn(exe, [await rune("While open")], { env: environment }); // hands over to the running window
    await expect(third.locator(".project-title")).toHaveText("While open");
    console.log("opens .rune files");

    writeFileSync(join(work, "text.rune"), "not a project");
    spawn(exe, [join(work, "text.rune")], { env: environment });
    await expect(third.getByRole("dialog", { name: "File not opened" })).toBeVisible();
    await third.getByRole("button", { name: "Close" }).last().click();
    console.log("refuses a file that is not a project");

    await third.waitForTimeout(500);
    const id = /#\/p\/([\w-]+)/.exec(third.url())[1];
    await current.close();
    const stored = join(
      library,
      "documents",
      `r-${id.replace(/[A-Z]/g, (c) => `=${c.toLowerCase()}`)}.bin`,
    );
    if (!existsSync(stored))
      throw new Error(`No ${stored} in ${readdirSync(join(library, "documents"))}`);
    writeFileSync(stored, '{"half": "a docu');
    current = await open();
    const last = current.page;
    await last.evaluate((p) => {
      location.hash = `#/p/${p}`;
    }, id);
    await last
      .getByRole("button", { name: /last good|Restore|Open/i })
      .first()
      .waitFor();
    await last.screenshot({ path: join(work, "5-damaged.png") });
    await last
      .getByRole("button", { name: /last good|Restore/i })
      .first()
      .click();
    await expect(last.locator(".project-title")).toContainText("While open");
    await last.screenshot({ path: join(work, "6-restored.png") });
    console.log("restores a damaged project");
  }
  // Fonts of the designs come with the app.
  const font = await current.page.evaluate(async () => {
    const css = await (
      await fetch("http://rune-fonts.localhost/css2?family=Fraunces:wght@700&display=swap")
    ).text();
    const address = /http:\/\/rune-fonts\.localhost\/[^)]+/.exec(css)?.[0];
    const file = address ? await (await fetch(address)).arrayBuffer() : new ArrayBuffer(0);
    return file.byteLength;
  });
  if (font < 5000) throw new Error("The app's own fonts do not load");
  console.log("the fonts of the designs load without the internet");

  if (!look) {
    // The workspace on this computer: no server, no password, and nothing left running afterwards.
    await current.close();
    current = await open();
    let page = current.page;
    await page.evaluate(() => {
      location.hash = "#/";
    });
    // People get the app without a word of a server (ADR-0060).
    if (await page.getByRole("button", { name: "Sign in", exact: true }).count())
      throw new Error("The app offers to sign in to a server");
    await page.getByRole("button", { name: "Workspace on this computer" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
    const account = page.getByRole("button", { name: "Your workspace" });
    const began = Date.now();
    await expect(account).toBeVisible({ timeout: 90_000 });
    console.log(`the workspace on this computer opens after ${Date.now() - began} ms`);
    await page.evaluate(() => {
      location.hash = "#/b/new";
    });
    await page.getByRole("textbox", { name: "Name" }).fill("Northwind Studio");
    await page.getByRole("button", { name: "Create organisation" }).click();
    await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
    await page.screenshot({ path: join(work, "7-workspace.png") });
    const home = new URL(page.url()).hash;
    const port = Number(readFileSync(join(data, "service/port"), "utf8"));
    await current.close();
    await expect
      .poll(
        () =>
          fetch(`http://127.0.0.1:${port}/health`).then(
            () => "runs",
            () => "stopped",
          ),
        {
          timeout: 15_000,
        },
      )
      .toBe("stopped");
    await expect
      .poll(() => existsSync(join(data, "service/pgdata/postmaster.pid")), { timeout: 15_000 })
      .toBe(false);
    console.log("its service and database stop with the app");
    current = await open();
    page = current.page;
    await page.evaluate((hash) => {
      location.hash = hash;
    }, home);
    await expect(page.getByRole("heading", { name: "Northwind Studio" })).toBeVisible({
      timeout: 60_000,
    });
    console.log("the workspace is there again after a restart");
    await page.evaluate(() => {
      location.hash = "#/";
    });
    await page.getByRole("button", { name: "Your workspace" }).click();
    await page.getByRole("menuitem", { name: "Close workspace" }).click();
    await expect(page.getByRole("button", { name: "Workspace on this computer" })).toBeVisible();
    await page.waitForTimeout(500);
  }
  // Being signed out is a 401, which the browser logs by itself.
  const real = errors.filter((e) => !/status of 401/.test(e));
  if (real.length) throw new Error(`Errors in the app:\n${real.join("\n")}`);
  console.log(look ? "PASSED: the app shows Rune" : "PASSED");
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  console.error("FAILED:", error.message, errors);
  process.exitCode = 1;
} finally {
  await current?.close();
  // Only what this run made: neither existed when it started.
  // The database needs a moment to close its files.
  if (!look || !hadData) {
    await new Promise((ok) => setTimeout(ok, 3000));
    rmSync(hadData ? library : data, { recursive: true, force: true, maxRetries: 10 });
  }
}
