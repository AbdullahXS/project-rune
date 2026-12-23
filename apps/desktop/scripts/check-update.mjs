/**
 * Offers the installed app a newer version, lets it install that from its own start page, and looks
 * whether Rune opens again as the new one with the projects still there. Then it offers forged ones.
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:update
 *
 * It uses a copy with a name, a folder and a key of its own, and leaves an installed Rune alone.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

process.argv.push("--id", "dev.rune.check");
const { attach, createApp, data, expect, root } = await import("./app-window.mjs");

const desktop = join(root, "apps/desktop");
const built = join(root, ".tmp/check");
const work = join(root, ".tmp/update check");
const home = join(work, "Rune");
const NEWER = "9.0.0";
if (existsSync(data)) {
  console.error(`${data} is left from another check. Look at it, and delete it.`);
  process.exit(1);
}
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const node = (...args) => execFileSync(process.execPath, args, { cwd: desktop, stdio: "pipe" });
const made = join(work, "made");
node(
  "scripts/build-setup.mjs",
  "--exe",
  join(built, "rune.exe"),
  "--version",
  NEWER,
  "--out",
  made,
);
const setup = join(made, readdirSync(made)[0]);
/** Signs the installer for a version and returns the signature. */
const sign = (version) => {
  const cli = "node_modules/@tauri-apps/cli/tauri.js";
  node(cli, "signer", "sign", "-f", join(built, "key"), "-p", "", "--app-version", version, setup);
  return readFileSync(`${setup}.sig`, "utf8");
};
const genuine = sign(NEWER);
const older = sign("0.0.1");

let offer = { version: NEWER, signature: genuine, bytes: readFileSync(setup) };
let asked = 0;
const server = createServer((request, answer) => {
  if (request.url !== "/latest.json") return answer.end(offer.bytes);
  asked++;
  const { version, signature } = offer;
  const url = "http://127.0.0.1:9335/setup.exe";
  answer.end(JSON.stringify({ version, platforms: { "windows-x86_64": { url, signature } } }));
}).listen(9335, "127.0.0.1");

execFileSync(setup, ["/S", "/N", `/D=${home}`], { windowsVerbatimArguments: true });
const list = join(home, "installed.txt");
const { open } = createApp(join(home, "rune.exe"), work);
let current;
try {
  current = await open();
  let { page } = current;
  let update = page.getByRole("button", { name: "Update", exact: true });
  await expect(update).toBeVisible();
  await page.screenshot({ path: join(work, "found.png") });
  const before = statSync(list).mtimeMs;

  const damaged = Buffer.from(offer.bytes);
  damaged[damaged.length >> 1] ^= 1;
  for (const [what, forged] of [
    ["a damaged installer", { ...offer, bytes: damaged }],
    ["an old version under a new number", { ...offer, signature: older }],
  ]) {
    const real = offer;
    offer = forged;
    await page.reload();
    await update.click();
    await expect(page.getByRole("button", { name: "Try update again" })).toBeVisible({
      timeout: 60_000,
    });
    if (statSync(list).mtimeMs !== before) throw new Error(`Rune installed ${what}`);
    console.log(`refuses ${what}`);
    offer = real;
  }

  await page.reload();
  await page
    .getByRole("button", { name: /^New project/ })
    .first()
    .click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Kept");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.goto(page.url().replace(/#.*/, "#/"));
  const started = Date.now();
  await update.click();
  await current.left;
  current = await attach(join(home, "rune.exe"));
  page = current.page;
  update = page.getByRole("button", { name: "Update", exact: true });
  await expect(page.getByRole("button", { name: /Kept/ }).first()).toBeVisible();
  console.log(`updated and open again after ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (statSync(list).mtimeMs === before) throw new Error("The files are still the old ones");
  if (existsSync(join(work, "Rune.old")) || existsSync(join(work, "Rune.new")))
    throw new Error("The update left a folder behind");

  offer = { ...offer, version: "0.0.1", signature: older };
  asked = 0;
  await page.reload();
  await expect.poll(() => asked).toBe(1);
  await page.waitForTimeout(500);
  await expect(update).toHaveCount(0);
  console.log("offers nothing older");

  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await page.screenshot({ path: join(work, "settings.png") });
  console.log("looks again from Settings\nPASSED");
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  console.error("FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await current?.close();
  server.close();
  server.closeAllConnections();
  // Only what this run made: it did not exist when it started.
  rmSync(data, { recursive: true, force: true, maxRetries: 10 });
}
