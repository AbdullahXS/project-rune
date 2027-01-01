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
const { answerQuestion } = await import("./save-dialog.mjs");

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

// The small update from the version this copy calls itself to the newer one.
const installed = JSON.parse(
  readFileSync(join(desktop, "src-tauri/tauri.conf.json"), "utf8"),
).version;
const pack = (version, out) =>
  node(
    "scripts/build-setup.mjs",
    "--exe",
    join(built, "rune.exe"),
    "--version",
    version,
    "--out",
    out,
  );
const oldFolder = join(work, "older");
pack(installed, oldFolder);
const oldSetup = join(oldFolder, readdirSync(oldFolder)[0]);
node("scripts/make-update.mjs", oldSetup, setup, oldFolder);
const smallFile = join(
  oldFolder,
  readdirSync(oldFolder).find((f) => f.includes("update-from")),
);
node(
  ...["node_modules/@tauri-apps/cli/tauri.js", "signer", "sign", "-f", join(built, "key")],
  ...["-p", "", "--app-version", NEWER, smallFile],
);
const small = {
  bytes: readFileSync(smallFile),
  signature: readFileSync(`${smallFile}.sig`, "utf8"),
};
console.log(
  `small update: ${(small.bytes.length / 1e6).toFixed(1)} MB instead of ${(statSync(setup).size / 1e6).toFixed(1)} MB`,
);

let offer = { version: NEWER, signature: genuine, bytes: readFileSync(setup) };
let asked = 0;
/** What was fetched, in order. */
const fetched = [];
/** Whether the small update is on offer. */
let withSmall = false;
const server = createServer((request, answer) => {
  if (request.url !== "/latest.json") {
    fetched.push(request.url);
    return answer.end(request.url === "/small.exe" ? small.bytes : offer.bytes);
  }
  asked++;
  const { version, signature } = offer;
  const url = "http://127.0.0.1:9335/setup.exe";
  const platforms = { "windows-x86_64": { url, signature } };
  if (withSmall)
    platforms[`windows-x86_64-from-${installed}`] = {
      url: "http://127.0.0.1:9335/small.exe",
      signature: small.signature,
    };
  answer.end(JSON.stringify({ version, platforms }));
}).listen(9335, "127.0.0.1");

const install = (file) =>
  execFileSync(file, ["/S", "/N", `/D=${home}`], { windowsVerbatimArguments: true, stdio: "pipe" });
install(oldSetup);
const list = join(home, "installed.txt");
const { open } = createApp(join(home, "rune.exe"), work);
let current;
try {
  // A file of the installed copy is not as it was delivered: the small update must leave all alone.
  const spoiled = join(home, "service/python/python312._pth");
  const right = readFileSync(spoiled);
  writeFileSync(spoiled, "changed");
  const listed = statSync(list).mtimeMs;
  let refused = false;
  try {
    install(smallFile);
  } catch {
    refused = true;
  }
  if (!refused || statSync(list).mtimeMs !== listed || readFileSync(spoiled, "utf8") !== "changed")
    throw new Error("The small update touched a copy it does not fit");
  if (existsSync(join(work, "Rune.new")))
    throw new Error("The refused update left a folder behind");
  writeFileSync(spoiled, right);
  console.log("the small update leaves a changed copy alone");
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
  withSmall = true;
  await page.reload();
  await expect(update).toBeVisible();
  fetched.length = 0;
  // Something is unfinished, as during an export: Rune asks, and stays when told to. What it fetched
  // is not fetched again.
  await page.evaluate(() => {
    window.unfinished = (event) => event.preventDefault();
    window.addEventListener("beforeunload", window.unfinished);
  });
  await update.click();
  await answerQuestion(join(home, "rune.exe"), "Update anyway?", false);
  await expect(update).toBeVisible();
  if (statSync(list).mtimeMs !== before) throw new Error("Rune updated although told not to");
  await page.evaluate(() => window.removeEventListener("beforeunload", window.unfinished));
  console.log("asks before an update that would lose something");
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
  if (fetched.join() !== "/small.exe") throw new Error(`It fetched ${fetched.join()}`);
  // The updated copy is, file by file, what the whole installer makes.
  const whole = join(work, "Whole");
  execFileSync(setup, ["/S", "/N", `/D=${whole}`], { windowsVerbatimArguments: true });
  const names = readFileSync(join(whole, "installed.txt"), "utf8").split("\n").sort();
  if (readFileSync(list, "utf8").split("\n").sort().join() !== names.join())
    throw new Error("The small update brought other files than the installer");
  for (const name of names)
    if (!readFileSync(join(whole, name)).equals(readFileSync(join(home, name))))
      throw new Error(`${name} differs after the small update`);
  console.log(`the small update made the same ${names.length} files as the installer`);

  withSmall = false;
  offer = { ...offer, version: "0.0.1", signature: older };
  asked = 0;
  await page.reload();
  // Once for a small update, once for the whole.
  await expect.poll(() => asked).toBeGreaterThan(0);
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
