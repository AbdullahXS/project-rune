/**
 * Installs, updates and removes Rune with the built installer, and looks at what Windows then knows.
 *
 *   node scripts/check-setup.mjs [--former <installer of an earlier version>]
 *
 * It uses the real Start menu and list of apps, so it refuses to run where Rune is installed.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { watchOwnFolders } from "./own-folders.mjs";

watchOwnFolders();

const root = fileURLToPath(new URL("../../../", import.meta.url));
const made = join(root, "apps/desktop/src-tauri/target/release/bundle/setup");
const setup = join(
  made,
  readdirSync(made).find((f) => /\d_x64-setup\.exe$/.test(f)),
);
const at = process.argv.indexOf("--former");
const former = at > 0 ? process.argv[at + 1] : null;
const APP = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Rune";
const OPEN = "HKCU\\Software\\Classes\\Rune project\\shell\\open\\command";
const link = join(process.env.APPDATA, "Microsoft/Windows/Start Menu/Programs/Rune.lnk");
const data = join(process.env.LOCALAPPDATA, "dev.rune.desktop");

const registry = (key, ...value) => {
  const said = spawnSync("reg", ["query", key, ...value], { encoding: "utf8" });
  return said.status === 0 ? said.stdout : null;
};
const need = (truth, what) => {
  if (!truth) throw new Error(what);
};
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const run = (what, file, options) => {
  const started = Date.now();
  // As typed: the installers read the folder to the end of the line, without quotes.
  execFileSync(file, options, { windowsVerbatimArguments: true, stdio: "inherit" });
  console.log(`${what}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
};

if (registry(APP) || existsSync(data) || existsSync(link)) {
  console.error("Rune is installed or in use here. This check only runs where it is not.");
  process.exit(1);
}
const work = join(root, ".tmp/setup check");
const folder = join(work, "Rune");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(join(data, "library"), { recursive: true });
const project = join(data, "library/kept.txt");
writeFileSync(project, "a project");

if (former) {
  run("an earlier version", former, ["/S", `/D=${folder}`]);
  // The next one goes where Windows says, so that has to be here.
  need(registry(APP, "/v", "InstallLocation")?.includes(folder), "It went to another folder");
}
run("installed", setup, former ? ["/S"] : ["/S", `/D=${folder}`]);
const installed = () => {
  for (const f of ["rune.exe", "uninstall.exe", "service/python/python.exe", "fonts"])
    need(existsSync(join(folder, f)), `${f} is missing`);
  const { version } = JSON.parse(
    execFileSync(
      process.execPath,
      ["-p", "JSON.stringify(require('./src-tauri/tauri.conf.json'))"],
      {
        cwd: join(root, "apps/desktop"),
        encoding: "utf8",
      },
    ),
  );
  need(registry(APP, "/v", "DisplayVersion")?.includes(version), "Windows lists another version");
  need(registry(APP, "/v", "InstallLocation")?.includes(folder), "Windows lists another folder");
  need(registry(OPEN)?.includes(join(folder, "rune.exe")), ".rune files open elsewhere");
  need(existsSync(link), "Rune is not in the Start menu");
  need(readdirSync(work).length === 1, `left behind: ${readdirSync(work)}`);
  need(existsSync(project), "a project is gone");
};
installed();
// Something of the person's own in the folder must survive both.
writeFileSync(join(folder, "mine.txt"), "mine");
run("updated in place", setup, ["/S"]);
need(existsSync(join(folder, "rune.exe")), "the update lost Rune");
const mine = join(folder, "mine.txt");
need(existsSync(mine), "the update deleted a file that is not Rune's");
rmSync(mine);
installed();
run("removed", join(folder, "uninstall.exe"), ["--uninstall", "/S"]);
for (let i = 0; i < 40 && existsSync(folder); i++) await wait(500);
need(!existsSync(folder), "the folder is still there");
need(!registry(APP) && !registry(OPEN) && !existsSync(link), "Windows still lists Rune");
need(existsSync(project), "removing Rune took a project along");
rmSync(work, { recursive: true, force: true });
rmSync(data, { recursive: true, force: true });
console.log("PASSED");
