/** Starts the built Windows app and hands its window to Playwright. Shared by the check scripts. */
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../../", import.meta.url));
const require = createRequire(join(root, "apps/studio/package.json"));
const { chromium, expect } = require("@playwright/test");

export { expect };

/** `--exe <path>` checks another copy, such as an installed one. */
const at = process.argv.indexOf("--exe");
export const exe =
  at > 0 ? process.argv[at + 1] : join(root, "apps/desktop/src-tauri/target/release/rune.exe");
/** `--id <name>` for a copy built under another name (build:check), which has data of its own. */
const named = process.argv.indexOf("--id");
export const id = named > 0 ? process.argv[named + 1] : "dev.rune.desktop";
export const data = join(process.env.LOCALAPPDATA, id);
const PORT = 9334;

/** The app that an update opened again: it kept the port, but this script did not start it. */
export async function attach(exe) {
  let browser;
  for (let i = 0; !browser; i++) {
    await new Promise((ok) => setTimeout(ok, 500));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch((error) => {
      if (i > 120) throw error;
    });
  }
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(15_000);
  await expect(page.locator("#root")).not.toBeEmpty({ timeout: 20_000 });
  const close = async () => {
    await browser.close().catch(() => {});
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "Get-Process rune | Where-Object Path -eq $env:RUNE_EXE | Stop-Process",
      ],
      { env: { ...process.env, RUNE_EXE: exe } },
    );
    await new Promise((ok) => setTimeout(ok, 1500));
  };
  return { page, close };
}

export function createApp(exe, work) {
  const errors = [];
  const environment = {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    WEBVIEW2_USER_DATA_FOLDER: join(work, "webview"),
  };
  async function open(...args) {
    const app = spawn(exe, args, {
      env: environment,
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
      page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
      page.on(
        "console",
        (m) => m.type() === "error" && errors.push(`${m.text()} ${m.location().url}`),
      );
      await expect(page.locator("#root")).not.toBeEmpty({ timeout: 20_000 });
      console.log(`shown after ${Date.now() - started} ms at ${page.url()}`);
      const close = async () => {
        await browser.close().catch(() => {});
        app.kill();
        await new Promise((ok) => setTimeout(ok, 1500));
      };
      /** As with the button in the corner: Rune may finish its work first. */
      const closeWindow = async () => {
        const left = new Promise((ok) => app.once("exit", () => ok(true)));
        execFileSync("powershell", [
          "-NoProfile",
          "-Command",
          `exit [int](-not (Get-Process -Id ${app.pid}).CloseMainWindow())`,
        ]);
        const late = new Promise((ok) => setTimeout(() => ok(false), 15_000));
        if (!(await Promise.race([left, late]))) throw new Error("The window did not close.");
        await browser.close().catch(() => {});
        await new Promise((ok) => setTimeout(ok, 1500));
      };
      const left = new Promise((ok) => app.once("exit", ok));
      return { page, close, closeWindow, left };
    } catch (error) {
      app.kill();
      throw error;
    }
  }
  return { open, errors, environment };
}
