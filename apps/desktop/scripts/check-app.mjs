/**
 * Starts the built Windows app and proves it shows Rune, then makes a project, restarts and finds it again.
 *
 *   pnpm --filter @rune/desktop check:app            (after desktop:build)
 *
 * It uses the app's real folder, so it refuses to run once that folder holds a library.
 * With --look it only opens the app and takes a picture, which is safe at any time.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const { chromium, expect } = createRequire(join(root, "apps/studio/package.json"))(
  "@playwright/test",
);
const exe = join(root, "apps/desktop/src-tauri/target/release/rune-desktop.exe");
const work = join(root, ".tmp/desktop-check");
const data = join(process.env.LOCALAPPDATA, "dev.rune.desktop");
const library = join(data, "library");
const look = process.argv.includes("--look");
const PORT = 9334;

if (!look && existsSync(library)) {
  console.error(`${library} exists. This check only runs where Rune has no projects; use --look.`);
  process.exit(1);
}
const hadData = existsSync(data);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const errors = [];
async function open() {
  const app = spawn(exe, [], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
      WEBVIEW2_USER_DATA_FOLDER: join(work, "webview"),
    },
  });
  const started = Date.now();
  let browser;
  try {
    while (!browser) {
      if (app.exitCode !== null) throw new Error("The app closed. Is Rune already open?");
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch((error) => {
        if (Date.now() - started > 30_000) throw error;
      });
      await new Promise((ok) => setTimeout(ok, 200));
    }
    const page = browser.contexts()[0].pages()[0];
    page.setDefaultTimeout(15_000);
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await expect(page.locator("#root")).not.toBeEmpty({ timeout: 20_000 });
    console.log(`shown after ${Date.now() - started} ms at ${page.url()}`);
    const close = async () => {
      await browser.close().catch(() => {});
      app.kill();
      await new Promise((ok) => setTimeout(ok, 1500));
    };
    return { page, close };
  } catch (error) {
    app.kill();
    throw error;
  }
}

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
  }
  if (errors.length) throw new Error(`Errors in the app:\n${errors.join("\n")}`);
  console.log(look ? "PASSED: the app shows Rune" : "PASSED: shows, creates, restarts, reopens");
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  console.error("FAILED:", error.message, errors);
  process.exitCode = 1;
} finally {
  await current?.close();
  // Only what this run made: neither existed when it started.
  if (!look) rmSync(hadData ? library : data, { recursive: true, force: true });
}
