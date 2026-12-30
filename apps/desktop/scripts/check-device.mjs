/**
 * Puts a built app on this Mac, on an iOS simulator or on an Android emulator, starts it, hands it a
 * `.rune` file the way the system does, and waits until the project is in the app's own library. Only
 * a page that loaded, read the file and saved through Rust gets it there. A Mac is then told to quit
 * from outside, as the Dock does it: Rune first says no, lets the page save, and ends by itself.
 *
 * Android's emulator lets the page itself be reached. There a section is added, the app is ended and
 * started again, and the page is exported through the system's own dialog. A Mac and an iPhone have no
 * such way in, so that part is not proven there.
 *
 *   node scripts/check-device.mjs macos <Rune.app>
 *   node scripts/check-device.mjs ios <Rune.app>       (a simulator is booted)
 *   node scripts/check-device.mjs android <rune.apk>   (an emulator is running, with adb root)
 *
 * It writes into the app's real folder, so on a Mac it refuses to run once there is a library.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const { createDocument } = await import("../../../packages/document/src/index.ts");
const { packRune } = await import("../../studio/src/features/rune-file.ts");

const { _android, expect } = createRequire(new URL("../../studio/package.json", import.meta.url))(
  "@playwright/test",
);

const ID = "dev.rune.desktop";
const [system, app] = process.argv.slice(2);
if (!app || !existsSync(app)) throw new Error("usage: check-device.mjs macos|ios|android <app>");

const work = fileURLToPath(new URL("../../../.tmp/device-check", import.meta.url));
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const file = join(work, "from-outside.rune");
const project = await packRune(createDocument({ name: "From outside" }), new Map());
writeFileSync(file, Buffer.from(await project.arrayBuffer()));

const run = (command, ...args) =>
  execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const QUIET = { stdio: "ignore", timeout: 30_000 };
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const listed = (folder) => (existsSync(folder) ? readdirSync(folder) : []);

/** Each names how to start the app, hand it the file, and see its projects. */
const systems = {
  macos() {
    const data = join(homedir(), "Library/Application Support", ID);
    if (existsSync(join(data, "library"))) throw new Error(`${data} is in use`);
    return {
      start: () => run("open", "-a", app),
      alive: () => run("ps", "-axo", "command").includes(`${app}/Contents/MacOS/`),
      hand: () => run("open", "-a", app, file),
      projects: () => listed(join(data, "library/documents")),
      picture: (to) => run("screencapture", "-x", to),
      // Rune answers "not now", which the script calls an error.
      quit: () => execFileSync("osascript", ["-e", `tell application id "${ID}" to quit`], QUIET),
    };
  },
  ios() {
    run("xcrun", "simctl", "install", "booted", app);
    const data = run("xcrun", "simctl", "get_app_container", "booted", ID, "data");
    return {
      start: () => run("xcrun", "simctl", "launch", "booted", ID),
      alive: () => run("xcrun", "simctl", "spawn", "booted", "launchctl", "list").includes(ID),
      // Whether a simulator passes a file on this way differs between versions of Xcode.
      sure: false,
      hand: () => run("xcrun", "simctl", "openurl", "booted", `file://${file}`),
      projects: () => listed(join(data, "Library/Application Support", ID, "library/documents")),
      picture: (to) => run("xcrun", "simctl", "io", "booted", "screenshot", to),
    };
  },
  android() {
    const adb = (...args) => run("adb", ...args);
    adb("root");
    adb("wait-for-device");
    adb("install", "-r", app);
    adb("push", file, "/sdcard/Download/");
    // The system's own list of files, from which it makes the address another app would send.
    adb("shell", "content call --uri content://media --method scan_volume --arg external_primary");
    const row = adb(
      "shell",
      `content query --uri content://media/external/file --projection _id --where "_display_name='${basename(file)}'"`,
    );
    const number = /_id=(\d+)/.exec(row)?.[1];
    if (!number) throw new Error(`The file is not in the list: ${row}`);
    const activity = `${ID}/.MainActivity`;
    return {
      start: () => adb("shell", `am start -W -n ${activity}`),
      alive: () => adb("shell", `pidof ${ID} || true`) !== "",
      // Not as root: Android lets no app read a file that root hands over.
      hand: () =>
        adb(
          "shell",
          `su shell am start -W -a android.intent.action.VIEW -d content://media/external/file/${number} -t application/octet-stream --grant-read-uri-permission -n ${activity}`,
        ),
      projects: () =>
        adb("shell", `find /data/data/${ID} -path '*/library/documents/*' -type f || true`)
          .split("\n")
          .filter(Boolean),
      async page() {
        const [device] = await _android.devices();
        const page = await (await device.webView({ pkg: ID })).page();
        page.setDefaultTimeout(30_000);
        return page;
      },
      end: () => adb("shell", `am force-stop ${ID}`),
      /** Presses what is written on the screen of the system, outside Rune's page. */
      async press(words) {
        for (let tries = 0; tries < 15; tries++) {
          await wait(2);
          adb("shell", "uiautomator dump /sdcard/screen.xml || true");
          const screen = adb("shell", "cat /sdcard/screen.xml || true");
          const node = [...screen.matchAll(/<node [^>]*>/g)].find(([n]) => words.test(n))?.[0];
          const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node ?? "");
          if (!box) continue;
          const [x1, y1, x2, y2] = box.slice(1).map(Number);
          return adb("shell", `input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
        }
        throw new Error(`Nothing on the screen says ${words}`);
      },
      saved: () => adb("shell", "ls /sdcard/Download /sdcard/Documents 2>/dev/null || true"),
      picture(to) {
        adb("shell", "screencap -p /sdcard/look.png");
        adb("pull", "/sdcard/look.png", to);
      },
    };
  },
};

const here = systems[system]?.();
if (!here) throw new Error(`unknown system: ${system}`);
/** Only for the eye: a system that gives no picture proves nothing against Rune. */
const picture = (name) => {
  try {
    here.picture(join(work, name));
  } catch {
    console.log(`::warning::No picture ${name}`);
  }
};
/** Each part has its own result, so that one run shows every fault. */
const faults = [];
async function part(name, work) {
  try {
    console.log(`${name}: ${(await work()) ?? "yes"}`);
    return true;
  } catch (error) {
    faults.push(name);
    console.log(`::error title=${name}::${error.message.split("\n")[0]}`);
    console.log(error.stack);
    picture(`fault-${faults.length}.png`);
    return false;
  }
}

const started = await part("It starts", async () => {
  here.start();
  await wait(30);
  picture("1-started.png");
  if (!here.alive()) throw new Error("The app ended by itself");
  if (here.projects().length > 0) throw new Error("There is a project before one was opened");
});

let found = [];
if (started) {
  await part("It opens a project from outside", async () => {
    here.hand();
    for (let tries = 0; tries < 40 && found.length === 0; tries++) {
      await wait(3);
      found = here.projects();
    }
    picture("2-opened.png");
    if (!here.alive()) throw new Error("The app ended while it opened a file");
    if (here.sure === false && found.length === 0) {
      console.log("::warning::This simulator did not pass the file on, so it is not proven here");
      return "not proven";
    }
    if (found.length !== 1) throw new Error(`Expected one project, found ${found.length}`);
  });
}

if (here.page && found.length > 0) {
  // Clicks, not taps: a page reached this way counts as one without touch, and Playwright refuses.
  const heading = (page) => page.frameLocator('iframe[title="Page preview"]').locator("h1");
  const kept = await part("What is changed is there after a restart", async () => {
    let page = await here.page();
    await expect(page.locator(".project-title")).toHaveText("From outside", { timeout: 30_000 });
    await page.getByRole("button", { name: "Insert", exact: true }).first().click();
    await page.getByRole("menuitem", { name: /^Hero, centered/ }).click();
    await expect(heading(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeAttached({
      timeout: 30_000,
    });
    picture("3-changed.png");
    here.end();
    await wait(3);
    here.start();
    await wait(15);
    page = await here.page();
    // Its picture may add words of its own to the button.
    const project = page.locator(".project-open", { hasText: "From outside" }).first();
    // Either the start page or the project itself. A frame cannot be part of an "or".
    await expect
      .poll(async () => (await project.isVisible()) || (await heading(page).isVisible()), {
        timeout: 30_000,
      })
      .toBe(true);
    if (await project.isVisible()) await project.click();
    await expect(heading(page)).toBeVisible({ timeout: 30_000 });
    picture("4-again.png");
  });
  if (kept) {
    await part("It exports through the system's dialog", async () => {
      const page = await here.page();
      await page.getByRole("button", { name: "Export", exact: true }).first().click();
      const dialog = page.getByRole("dialog", { name: "Export" });
      await dialog.getByRole("button", { name: "Export file" }).click();
      await here.press(/text="save"/i);
      let files = "";
      for (let tries = 0; tries < 20 && !/from-outside-website/.test(files); tries++) {
        await wait(2);
        files = here.saved();
      }
      picture("5-exported.png");
      if (!/from-outside-website/.test(files)) throw new Error(`No file in: ${files}`);
    });
  }
}

if (here.quit && here.alive()) {
  await part("It ends when it is told to", async () => {
    try {
      here.quit();
    } catch {
      // Said above: the first answer is no.
    }
    for (let tries = 0; tries < 20 && here.alive(); tries++) await wait(1);
    if (here.alive()) throw new Error("It is still there after 20 seconds");
    if (here.projects().length !== found.length) throw new Error("Quitting lost a project");
  });
}
// The connection to the emulator would otherwise keep this script alive for ever.
process.exit(faults.length > 0 ? 1 : 0);
