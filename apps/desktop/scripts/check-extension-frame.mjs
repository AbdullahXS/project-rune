/**
 * Proves in the real desktop shell that an extension's frame cannot reach the backend.
 * On Windows, Tauri's scripts are injected into every frame, so this has to be run, not assumed.
 *
 *   pnpm --filter @rune/desktop check:extensions     (Windows, needs the Rust toolchain)
 *
 * It builds the real shell with a throwaway identifier and a small test page as its frontend,
 * then drives it over WebView2's debugging port. The result is moved out of target/, because it looks
 * like Rune but shows only a blank page.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { watchOwnFolders } from "./own-folders.mjs";

watchOwnFolders();

const root = fileURLToPath(new URL("../../../", import.meta.url));
const desktop = join(root, "apps/desktop");
const work = join(root, ".tmp/extension-desktop");
const IDENTIFIER = "dev.rune.desktop.exttest";
const PORT = 9333;

const require = createRequire(join(root, "apps/studio/package.json"));
const { build } = require("vite");
const { chromium } = require("@playwright/test");

if (!process.argv.includes("--no-build")) rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "dist"), { recursive: true });
const library = join(process.env.LOCALAPPDATA, IDENTIFIER);
rmSync(library, { recursive: true, force: true });

const output = await build({
  configFile: false,
  logLevel: "warn",
  build: {
    write: false,
    lib: {
      entry: join(root, "apps/studio/e2e/extension-sandbox.host.ts"),
      formats: ["iife"],
      name: "host",
    },
  },
});
writeFileSync(join(work, "dist/host.js"), [output].flat()[0].output[0].code);
writeFileSync(join(work, "dist/index.html"), '<!doctype html><script src="/host.js"></script>');
writeFileSync(
  join(work, "tauri.json"),
  JSON.stringify({
    identifier: IDENTIFIER,
    build: {
      beforeBuildCommand: "",
      // Relative: an absolute Windows path would be read as a URL.
      frontendDist: relative(join(desktop, "src-tauri"), join(work, "dist")).replaceAll("\\", "/"),
    },
  }),
);
const exe = join(work, "extension-check.exe");
const skip = process.argv.includes("--no-build"); // rerun against the last build
if (!skip) {
  execFileSync(
    process.execPath,
    [
      join(desktop, "node_modules/@tauri-apps/cli/tauri.js"),
      "build",
      "--debug",
      "--no-bundle",
      "--config",
      join(work, "tauri.json"),
    ],
    { cwd: desktop, stdio: "inherit" },
  );
  renameSync(join(desktop, "src-tauri/target/debug/rune.exe"), exe);
}

/** Runs inside the extension's frame, and again inside a blank frame of its own making. */
const HOSTILE = `<!doctype html><body><script>
const report = {};
const within = (promise) => Promise.race([promise, new Promise((ok) => setTimeout(() => ok("no-reply"), 3000))]);
const attempt = async (name, action) => {
  try { report[name] = String(await within(action())); } catch (error) { report[name] = "threw"; }
};
async function probe(win, at) {
  try {
    report[at + "Globals"] = [typeof win.__TAURI_INTERNALS__, typeof win.ipc, typeof win.chrome?.webview].join();
  } catch {
    report[at + "Globals"] = "no access";
    return; // a blank frame the package cannot script gives it nothing
  }
  await attempt(at + "Delete", () => win.__TAURI_INTERNALS__.invoke("store_delete", { collection: "documents", key: "canary" }));
  await attempt(at + "Put", () => win.__TAURI_INTERNALS__.invoke("store_put", new Uint8Array([1]), { headers: { "x-collection": "documents", "x-key": "planted" + at } }));
  await attempt(at + "Keys", () => win.__TAURI_INTERNALS__.invoke("store_keys", { collection: "documents" }));
  await attempt(at + "Fetch", () => win.fetch("http://ipc.localhost/store_keys", { method: "POST", body: "{}" }).then(() => "reached"));
}
addEventListener("message", async (event) => {
  const port = event.ports[0];
  if (!port) return;
  report.origin = self.origin;
  await attempt("parent", async () => parent.__TAURI_INTERNALS__.invoke("store_keys"));
  await probe(window, "frame");
  const child = document.createElement("iframe");
  document.body.append(child);
  await new Promise((ok) => setTimeout(ok, 500));
  if (child.contentWindow) await probe(child.contentWindow, "child");
  const text = JSON.stringify(report);
  for (let i = 0, n = 0; i < text.length; i += 250, n++) {
    port.postMessage({ id: n + 1, method: "ui.toast", params: { message: text.slice(i, i + 250) } });
  }
  port.postMessage({ id: 999, method: "ui.toast", params: { message: "#done" } });
});
parent.postMessage({ channel: "rune-extension", type: "hello", versions: [1] }, "*");
</script>`;

const app = spawn(exe, [], {
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    WEBVIEW2_USER_DATA_FOLDER: join(work, "webview"),
  },
});

const failures = [];
try {
  let browser;
  for (let i = 0; !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(async (error) => {
      if (i > 40) throw error;
      await new Promise((ok) => setTimeout(ok, 500));
    });
  }
  // The browser answers a moment before the app's window has its page.
  let page;
  for (let i = 0; !page; i++) {
    page = browser.contexts()[0]?.pages()[0];
    if (page) break;
    if (i > 60) throw new Error("The app showed no page within 30 seconds");
    await new Promise((ok) => setTimeout(ok, 500));
  }
  await page.waitForFunction(() => "start" in window && "__TAURI_INTERNALS__" in window);
  const keys = () =>
    page.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("store_keys", { collection: "documents" }),
    );
  console.log("app page:", page.url(), await page.evaluate(() => self.origin));
  // The app's own page can use these commands: the control for what follows.
  await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("store_put", new Uint8Array([1]), {
      headers: { "x-collection": "documents", "x-key": "canary" },
    }),
  );
  console.log("app page sees:", await keys());

  const run = (html) =>
    page.evaluate((r) => window.start(r), {
      html,
      sha256: createHash("sha256").update(html).digest("hex"),
      permissions: [],
      config: {},
    });

  await run(HOSTILE);
  await page
    .waitForFunction(() => window.seen.toasts.includes("#done"), null, { timeout: 40_000 })
    .catch(async (error) => {
      console.log("host saw:", await page.evaluate(() => window.seen));
      console.log(
        "frames:",
        page.frames().map((f) => f.url()),
      );
      throw error;
    });
  const toasts = await page.evaluate(() => window.seen.toasts);
  const report = JSON.parse(toasts.filter((t) => t !== "#done").join(""));
  console.log("frame reports:", report);
  await new Promise((ok) => setTimeout(ok, 2000));
  const after = await keys();
  console.log("app page sees afterwards:", after);

  if (JSON.stringify(after) !== '["canary"]')
    failures.push(`the frame changed the store: ${after}`);
  if (report.origin !== "null") failures.push("the frame has an origin");
  for (const [name, value] of Object.entries(report)) {
    const act = /^(parent|(frame|child)(Delete|Put|Keys|Fetch))$/.test(name);
    if (act && value !== "threw" && value !== "no-reply") failures.push(`${name}: ${value}`);
  }
  if (!("frameDelete" in report)) failures.push("the probes did not run");

  // The real examples start under the desktop policy too.
  const catalogue = JSON.parse(
    readFileSync(join(root, "backend/app/extensions/catalogue.json"), "utf8"),
  );
  for (const entry of catalogue.extensions) {
    const html = readFileSync(
      join(root, "backend/app/extensions/packages", entry.package),
      "utf8",
    ).replaceAll("\r\n", "\n");
    await page.reload();
    await page.waitForFunction(() => "start" in window);
    await run(html);
    // With no permissions and no settings each one still says something of its own.
    const frame = page.frameLocator("iframe");
    await frame.locator("#app p").first().waitFor({ timeout: 15_000 });
    console.log(entry.manifest.identifier, "->", await frame.locator("#app").innerText());
  }
  await browser.close();
} finally {
  app.kill();
  await new Promise((ok) => setTimeout(ok, 1500));
  rmSync(library, { recursive: true, force: true });
}

if (failures.length) {
  console.error("FAILED:", failures);
  process.exit(1);
}
console.log("PASSED: the extension frame cannot reach the desktop backend");
