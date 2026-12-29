/**
 * "Project file…" in the built Windows app: a project that Rune keeps in a file of the person's choice.
 * Rune writes there by itself, so each way it can go wrong is tried: the old file has to stay whole,
 * nothing may be left beside it, the person has to be told, and the project in Rune is not touched.
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:project-file --exe <copy>/rune.exe --id dev.rune.check
 *
 * A stick that is pulled out is played by a drive letter for a folder. A full disk needs an
 * administrator to make a tiny one, so it is only tried on GitHub.
 */
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createApp, data, exe, expect, root } from "./app-window.mjs";
import { saveAs } from "./save-dialog.mjs";

if (existsSync(data)) throw new Error(`${data} is there already. Use a copy with data of its own.`);
const { readRunePackage } = await import("../../studio/src/features/rune-file.ts");

const work = join(root, ".tmp/project-file-check");
rmSync(work, { recursive: true, force: true });
const folder = join(work, "files");
const stick = join(work, "stick");
for (const made of [folder, stick]) mkdirSync(made, { recursive: true });
const shop = join(folder, "Shop.rune");

const app = createApp(exe, work);
let current = await app.open();
let page = current.page;
const button = (name) => page.getByRole("button", { name, exact: true });
const design = () => page.frameLocator('iframe[title="Page preview"]');
const dialog = () => page.getByRole("dialog", { name: "Project file" });
const notice = () => page.getByRole("alert").filter({ hasText: "is not up to date" });
const names = (where) => readdirSync(where).sort().join();

/** How many headings of the section are in the file, read by Rune's own reader. */
async function inFile(path) {
  const read = await readRunePackage(new Uint8Array(readFileSync(path)));
  if (!read.ok) throw new Error(read.message ?? "The file cannot be read");
  return Object.values(read.doc.nodes).filter((n) => n.type === "section").length;
}
/** Adds a section and waits until Rune itself has it. */
let sections = 0;
async function change() {
  await button("Insert").click();
  await page.getByRole("menuitem", { name: /^Hero, centered/ }).click();
  sections += 1;
  await expect(design().locator("h1")).toHaveCount(sections);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
}
const written = (path) =>
  expect
    .poll(() => inFile(path).catch(() => -1), { timeout: 40_000, intervals: [1000] })
    .toBe(sections);
async function newProject(name) {
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await page
    .getByRole("button", { name: /^New project/ })
    .first()
    .click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill(name);
  await button("Create").click();
  await expect(page.locator(".project-title")).toHaveText(name);
}
async function openDialog() {
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Project file…" }).click();
  await expect(dialog()).toBeVisible();
}
const closeDialog = async () => {
  await page.keyboard.press("Escape");
  await expect(dialog()).toBeHidden();
};
/** A change that cannot be written: said, the file as before, nothing beside it, Rune has it all. */
async function refused(path, where, said) {
  const before = existsSync(path) ? readFileSync(path) : null;
  const beside = names(where);
  await change();
  await expect(notice()).toContainText(said, { timeout: 40_000 });
  await expect(notice()).toContainText("Everything is saved in Rune.");
  if (before && !readFileSync(path).equals(before)) throw new Error("The old file was changed");
  if (names(where) !== beside) throw new Error(`Left behind: ${names(where)}`);
}

const faults = [];
let pictures = 0;
async function part(name, does) {
  // Each builds on the one before, so nothing is pressed after the first that went wrong.
  if (faults.length) return console.log(`${name}: not tried`);
  try {
    console.log(`${name}: ${(await does()) ?? "yes"}`);
  } catch (error) {
    faults.push(name);
    console.log(
      `::error title=${name}::${String(error.message).split("\n").slice(0, 6).join(" ")}`,
    );
    await page.screenshot({ path: join(work, `failed-${faults.length}.png`) }).catch(() => {});
    await page.keyboard.press("Escape").catch(() => {});
  }
}
const picture = async (name) => {
  for (const colorScheme of ["light", "dark"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, colorScheme);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(work, `${++pictures}-${name}-${colorScheme}.png`) });
  }
};

try {
  await newProject("Shop");
  await change();

  await part("A file is chosen and written", async () => {
    await openDialog();
    await picture("empty");
    await button("Choose file…").click();
    await saveAs(exe, shop);
    await expect(dialog()).toContainText("Rune keeps it up to date.", { timeout: 30_000 });
    await expect(dialog()).toContainText("Shop.rune");
    await expect(dialog()).toContainText(folder);
    await picture("kept");
    await closeDialog();
    await written(shop);
    if (names(folder) !== "Shop.rune") throw new Error(`In the folder: ${names(folder)}`);
  });

  await part("A change goes into it by itself, and the last one when Rune closes", async () => {
    await change();
    await written(shop);
    await change();
    await current.closeWindow();
    if ((await inFile(shop)) !== sections) throw new Error("The last change is not in the file");
    current = await app.open();
    page = current.page;
    if (!/#\/p\//.test(page.url())) {
      await page.getByRole("button", { name: /^Shop/ }).first().click();
    }
    await expect(design().locator("h1")).toHaveCount(sections);
  });

  await part("A read-only file", async () => {
    chmodSync(shop, 0o444);
    try {
      await refused(shop, folder, "read-only");
      await picture("read-only");
    } finally {
      chmodSync(shop, 0o666);
    }
    await notice().getByRole("button", { name: "Try again" }).click();
    await expect(notice()).toBeHidden();
    await written(shop);
  });

  await part("A file that another program holds", async () => {
    const holder = spawn(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "$f = [IO.File]::Open($env:RUNE_HOLD, 'Open', 'Read', 'Read'); 'held'; Start-Sleep 300",
      ],
      { env: { ...process.env, RUNE_HOLD: shop }, stdio: ["ignore", "pipe", "inherit"] },
    );
    try {
      await new Promise((ok) => holder.stdout.once("data", ok));
      await refused(shop, folder, /open|in use/);
    } finally {
      const gone = new Promise((ok) => holder.once("exit", ok));
      holder.kill();
      await gone;
    }
    await notice().getByRole("button", { name: "Try again" }).click();
    await expect(notice()).toBeHidden();
    await written(shop);
  });

  await part("A file that somebody else changed", async () => {
    const theirs = Buffer.from("the work of somebody else");
    writeFileSync(shop, theirs);
    await refused(shop, folder, "changed outside Rune");
    await picture("changed");
    await notice().getByRole("button", { name: "Replace it" }).click();
    await expect(notice()).toBeHidden();
    await written(shop);
  });

  await part("Two projects, one file", async () => {
    const before = readFileSync(shop);
    const kept = sections;
    await newProject("Other");
    await openDialog();
    await button("Choose file…").click();
    await saveAs(exe, shop, { over: true });
    await expect(dialog().getByRole("alert")).toHaveText("Another project is kept in this file.");
    await picture("taken");
    await expect(button("Choose file…")).toBeVisible();
    await closeDialog();
    if (!readFileSync(shop).equals(before)) throw new Error("The file was changed");
    await page.evaluate(() => {
      location.hash = "#/";
    });
    await page.getByRole("button", { name: /^Shop/ }).first().click();
    await expect(design().locator("h1")).toHaveCount(kept);
  });

  /** Lets the project live on a drive from now on. */
  const moveTo = async (path) => {
    await openDialog();
    await button("Another file…").click();
    await saveAs(exe, path, { drive: path[0] });
    await expect(dialog()).toContainText("Rune keeps it up to date.", { timeout: 30_000 });
    await closeDialog();
  };

  await part("A stick that is pulled out and comes back", async () => {
    const letter = [..."RSTUVW"].find((l) => !existsSync(`${l}:\\`));
    execFileSync("subst", [`${letter}:`, stick]);
    let there = true;
    try {
      await moveTo(`${letter}:\\Stick.rune`);
      execFileSync("subst", [`${letter}:`, "/D"]);
      there = false;
      await refused(join(stick, "Stick.rune"), stick, "not there");
      await notice().getByRole("button", { name: "Try again" }).click();
      await expect(notice()).toContainText("The folder of this file is not there.");
      execFileSync("subst", [`${letter}:`, stick]);
      there = true;
      await notice().getByRole("button", { name: "Try again" }).click();
      await expect(notice()).toBeHidden();
      await written(join(stick, "Stick.rune"));
    } finally {
      if (there) execFileSync("subst", [`${letter}:`, "/D"]);
    }
  });

  await part("A full disk", async () => {
    if (!process.env.CI) return "not tried here, it needs an administrator";
    const image = join(work, "tiny.vhd");
    const script = join(work, "tiny.txt");
    const diskpart = (...lines) => {
      writeFileSync(script, `${lines.join("\r\n")}\r\n`);
      execFileSync("diskpart", ["/s", script], { stdio: "inherit" });
    };
    diskpart(
      `create vdisk file="${image}" maximum=12`,
      `select vdisk file="${image}"`,
      "attach vdisk",
      "create partition primary",
      "format fs=fat quick",
      "assign letter=Q",
    );
    try {
      await moveTo("Q:\\Full.rune");
      // Everything but a little room is taken.
      for (let size = 8 << 20, n = 0; size >= 4096; n += 1) {
        try {
          writeFileSync(`Q:\\fill-${n}`, Buffer.alloc(size));
        } catch {
          rmSync(`Q:\\fill-${n}`, { force: true });
          size >>= 1;
        }
      }
      copyFileSync("Q:\\Full.rune", join(work, "before.rune"));
      await refused("Q:\\Full.rune", "Q:\\", "not enough free space");
    } finally {
      diskpart(`select vdisk file="${image}"`, "detach vdisk");
    }
  });

  await part("It stops when told to, and the file stays", async () => {
    await openDialog();
    await button("Stop").click();
    await expect(button("Choose file…")).toBeVisible();
    await closeDialog();
    await expect(notice()).toBeHidden();
    if (!existsSync(join(stick, "Stick.rune"))) throw new Error("The file was deleted");
  });

  // Each write that was refused is also in the app's log, as it should be.
  const others = app.errors.filter((line) => !/project.file/i.test(line));
  if (others.length) throw new Error(`Errors in the app:\n${others.join("\n")}`);
  if (faults.length) throw new Error(faults.join(", "));
  console.log("PASSED");
} catch (error) {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await current.close();
  // Only what this run made: it did not exist when it started.
  rmSync(data, { recursive: true, force: true, maxRetries: 10 });
}
