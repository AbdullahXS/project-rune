/** Starts the built Windows app and hands its window to Playwright. Shared by the check scripts. */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { watchOwnFolders } from "./own-folders.mjs";

watchOwnFolders();

export const root = fileURLToPath(new URL("../../../", import.meta.url));
const require = createRequire(join(root, "apps/studio/package.json"));
const { chromium, expect } = require("@playwright/test");

export { chromium, expect };

/** `--exe <path>` checks another copy, such as an installed one. */
const at = process.argv.indexOf("--exe");
// In Windows' own spelling: processes are found by it.
export const exe = resolve(
  at > 0 ? process.argv[at + 1] : join(root, "apps/desktop/src-tauri/target/release/rune.exe"),
);
/** `--id <name>` for a copy built under another name (build:check), which has data of its own. */
const named = process.argv.indexOf("--id");
export const id = named > 0 ? process.argv[named + 1] : "dev.rune.desktop";
export const data = join(process.env.LOCALAPPDATA, id);
export const PORT = 9334;

/** On a computer where Rune starts for the first time, WebView2 answers before it has a page. */
async function firstPage(browser) {
  const started = Date.now();
  for (;;) {
    const page = browser.contexts()[0]?.pages()[0];
    if (page) return page;
    if (Date.now() - started > 20_000) throw new Error("Rune was reached but showed no page.");
    await new Promise((ok) => setTimeout(ok, 100));
  }
}

/** The app that an update opened again: it kept the port, but this script did not start it. */
export async function attach(exe) {
  let browser;
  for (let i = 0; !browser; i++) {
    await new Promise((ok) => setTimeout(ok, 500));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch((error) => {
      if (i > 120) throw error;
    });
  }
  const page = await firstPage(browser);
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

/** On GitHub nobody sees the screen. Only there: elsewhere it is somebody's own desktop. */
function describeFailure(work) {
  if (!process.env.CI) return;
  const look = `
    $to = $env:RUNE_LOOK
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $s = [Windows.Forms.SystemInformation]::VirtualScreen
    $p = New-Object Drawing.Bitmap $s.Width, $s.Height
    [Drawing.Graphics]::FromImage($p).CopyFromScreen($s.Left, $s.Top, 0, 0, $p.Size)
    $p.Save("$to\\desktop.png")
    & {
      Get-CimInstance Win32_Process | Where-Object Name -match 'rune|webview' | Format-List Name, ProcessId, ParentProcessId, CommandLine
      Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq ${PORT}
      Get-Process | Where-Object MainWindowTitle | Format-Table Id, ProcessName, Responding, MainWindowTitle
      Get-ChildItem "$env:LOCALAPPDATA\\dev.rune.*", "$to\\webview" -Depth 1 | Format-Table FullName, LastWriteTime
      & "$env:SystemRoot\\System32\\whoami.exe" /groups | Select-String 'Mandatory'
    } *>&1 | Out-String -Width 4000 | Set-Content "$to\\state.txt"
  `;
  try {
    execFileSync("powershell", ["-NoProfile", "-Command", look], {
      env: { ...process.env, RUNE_LOOK: work },
      stdio: "inherit",
    });
    console.log(readFileSync(join(work, "state.txt"), "utf8"));
  } catch (error) {
    console.error("Could not look at the desktop:", error.message);
  }
}

export function createApp(exe, work) {
  const errors = [];
  // Where the app's dialogs start in a copy of build:check, instead of the person's own documents.
  process.env.RUNE_SAVE_IN = resolve(work, "proposed");
  mkdirSync(process.env.RUNE_SAVE_IN, { recursive: true });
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
      const page = await firstPage(browser);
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
      /** The button in the corner. Rune may finish its work first, or ask. */
      const pressClose = () =>
        execFileSync("powershell", [
          "-NoProfile",
          "-Command",
          `exit [int](-not (Get-Process -Id ${app.pid}).CloseMainWindow())`,
        ]);
      const closeWindow = async () => {
        const left = new Promise((ok) => app.once("exit", () => ok(true)));
        pressClose();
        const late = new Promise((ok) => setTimeout(() => ok(false), 15_000));
        if (!(await Promise.race([left, late]))) throw new Error("The window did not close.");
        await browser.close().catch(() => {});
        await new Promise((ok) => setTimeout(ok, 1500));
      };
      const left = new Promise((ok) => app.once("exit", ok));
      return { page, close, closeWindow, pressClose, left };
    } catch (error) {
      describeFailure(work);
      app.kill();
      throw error;
    }
  }
  return { open, errors, environment };
}
