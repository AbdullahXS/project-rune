/**
 * What must not be lost, in the built Windows app: closing the window while a film is being exported,
 * and the workspace on this computer, saved in a file and brought back through Windows' own dialogs.
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:workspace --exe <copy>/rune.exe --id dev.rune.check
 *
 * All of Rune's data lies in a folder with letters such as Ö in its name, as with some Windows names.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createApp, data, exe, expect, id, root } from "./app-window.mjs";
import { answerQuestion, openFrom, saveAs } from "./save-dialog.mjs";

if (existsSync(data)) throw new Error(`${data} is there already. Use a copy with data of its own.`);
const work = join(root, ".tmp/workspace-check");
rmSync(work, { recursive: true, force: true });
// Beside the app's own data: PostgreSQL gives up the rights of an administrator, and in other places
// the rest may not be enough to write.
const named = join(dirname(data), "Örjan Łęcki's dev.rune.check");
const files = join(work, "files of Örjan");
if (existsSync(named)) throw new Error(`${named} is there already, from a run that was stopped.`);
for (const folder of [named, files]) mkdirSync(folder, { recursive: true });
// The service follows the link, so it and its database see the real name.
symlinkSync(named, data, "junction");

const { open, errors } = createApp(exe, work);
const step = (text) => console.log(text);
let current;
const page = () => current.page;
const button = (name) => page().getByRole("button", { name, exact: true });
const goTo = (hash) =>
  page().evaluate((to) => {
    location.hash = to;
  }, hash);

try {
  current = await open();
  await page()
    .getByRole("button", { name: /^New project/ })
    .first()
    .click();
  await page().getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Long film");
  await button("Create").click();
  await button("New composition").click();
  await page().getByRole("textbox", { name: "Seconds" }).fill("120");
  await page().getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await button("Add layer").click();
  await page().getByRole("menuitem", { name: "Rectangle", exact: true }).click();
  await button("Export").click();
  const dialog = page().getByRole("dialog", { name: "Export" });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: "Video" });
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await saveAs(exe, join(files, "film.mp4"));
  const percent = async () =>
    Number(/\d+/.exec((await button(/^Exports: /).textContent()) ?? "")?.[0] ?? -1);
  await expect.poll(percent, { timeout: 60_000 }).toBeGreaterThan(0);
  current.pressClose();
  await answerQuestion(exe, "Close anyway?", false);
  const at = await percent();
  await expect.poll(percent, { timeout: 60_000 }).toBeGreaterThan(at);
  await page().screenshot({ path: join(work, "1-goes-on.png") });
  step("closing asks while a film is exported, and the export goes on");
  let left = false;
  current.left.then(() => {
    left = true;
  });
  current.pressClose();
  await answerQuestion(exe, "Close anyway?", true);
  await expect.poll(() => left, { timeout: 15_000 }).toBe(true);
  if (readdirSync(files).length) throw new Error(`Left beside the film: ${readdirSync(files)}`);
  step("closed when told to, and no half film is left");
  await current.close();

  current = await open();
  await goTo("#/");
  await button("Workspace on this computer").click();
  await page().getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
  await expect(button("Your workspace")).toBeVisible({ timeout: 90_000 });
  if (!existsSync(join(named, "service/pgdata/PG_VERSION")))
    throw new Error("The workspace is not in the folder of this check");
  step("the workspace opens in a folder named after Örjan");
  await goTo("#/b/new");
  await page().getByRole("textbox", { name: "Name" }).fill("Örjan & Co");
  await button("Create organisation").click();
  await expect(page()).toHaveURL(/#\/b\/[^/]+\/home$/);
  const clients = new URL(page().url()).hash.replace(/home$/, "clients");
  const addClient = async (name) => {
    await goTo(clients);
    await page().getByRole("button", { name: "New client" }).first().click();
    const asked = page().getByRole("dialog");
    await asked.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await asked.getByRole("button", { name: "Create client" }).click();
    await expect(page().getByRole("heading", { level: 1, name })).toBeVisible();
  };
  await addClient("Müller Bakery");

  const openBackup = async () => {
    await goTo("#/");
    await button("More").click();
    await page().getByRole("menuitem", { name: "Backup…" }).click();
    return page().getByRole("region", { name: "Clients, jobs and deliveries" });
  };
  let part = await openBackup();
  await part.getByRole("button", { name: "Back up…" }).click();
  const file = join(files, "Workspace.runeworkspace");
  await saveAs(exe, file);
  await expect(part.getByRole("status")).toHaveText("The workspace is saved.", { timeout: 90_000 });
  await page().screenshot({ path: join(work, "2-saved.png") });
  if (readFileSync(file).toString("latin1", 0, 2) !== "PK") throw new Error("It is not an archive");
  step(
    `saved in one file of ${Math.round(statSync(file).size / 1000)} KB while the workspace is open`,
  );
  await page().keyboard.press("Escape");
  await addClient("Made afterwards");

  part = await openBackup();
  await part.getByRole("button", { name: "Restore…" }).click();
  await part.getByRole("button", { name: "Choose file…" }).click();
  await openFrom(exe, file);
  // The page starts anew by itself once the workspace of the file is in its place.
  await expect
    .poll(() => readdirSync(named), { timeout: 120_000 })
    .toContain("service-before-restore");
  await expect(button("Your workspace")).toBeVisible({ timeout: 90_000 });
  const there = async () => {
    await goTo(clients);
    await expect(page().getByText("Müller Bakery").first()).toBeVisible({ timeout: 60_000 });
    await expect(page().getByText("Made afterwards")).toHaveCount(0);
  };
  await there();
  await page().screenshot({ path: join(work, "3-restored.png") });
  step(
    "restored: the client of the file is there, the later one is not; the one before is put aside",
  );
  await current.closeWindow();
  current = await open();
  await there();
  step("still so after a restart");

  // The browser logs these by itself: being signed out, and the open connection to the service that a
  // restore stops, which tries again at once.
  const real = errors.filter(
    (e) => !/status of 401|ERR_(INCOMPLETE_CHUNKED_ENCODING|CONNECTION_REFUSED) .*\/live$/.test(e),
  );
  if (real.length) throw new Error(`Errors in the app:\n${real.join("\n")}`);
  console.log("PASSED");
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  const log = join(named, "service/service.log");
  if (existsSync(log)) console.error(readFileSync(log, "utf8").slice(-4000));
  console.error("FAILED:", error.message, errors);
  process.exitCode = 1;
} finally {
  await current?.close();
  // Only what this run made: neither was there when it started.
  unlinkSync(data);
  rmSync(named, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  // The app keeps its place in the workspace in the key store of Windows.
  const key = `refresh-token.${id}`;
  if (execFileSync("cmdkey", ["/list"], { encoding: "utf8" }).includes(key)) {
    execFileSync("cmdkey", [`/delete:${key}`]);
  }
}
