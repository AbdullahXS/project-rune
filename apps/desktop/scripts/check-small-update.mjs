/**
 * Installs an older version, puts the small update on it, and compares every file with what the whole
 * newer installer makes. A copy with a changed file must be refused and left as it is.
 *
 *   node scripts/check-small-update.mjs --from <older setup.exe> [--to <newer setup.exe>]
 *
 * Uses folders of its own under .tmp (option /N): an installed Rune is left alone.
 */
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { watchOwnFolders } from "./own-folders.mjs";
import { readPackage } from "./setup-format.mjs";

watchOwnFolders();

const desktop = fileURLToPath(new URL("../", import.meta.url));
const option = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? resolve(process.argv[at + 1]) : undefined;
};
const bundle = join(desktop, "src-tauri/target/release/bundle/setup");
const from = option("--from");
const to =
  option("--to") ??
  join(
    bundle,
    readdirSync(bundle).find((f) => f.endsWith("_x64-setup.exe")),
  );
if (!from) throw new Error("--from <older setup.exe>");
const versionOf = (file) => {
  const setup = readPackage(file);
  setup.close();
  return setup.version;
};
if (versionOf(from) === versionOf(to)) {
  // A released version whose installer is built again: nobody updates from it to itself.
  console.log(`both are ${versionOf(to)}, so there is no small update to check`);
  process.exit(0);
}

const work = join(desktop, "../../.tmp/small update check");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
console.log(
  execFileSync(process.execPath, [join(desktop, "scripts/make-update.mjs"), from, to, work], {
    encoding: "utf8",
  }).trim(),
);
const update = join(work, readdirSync(work)[0]);
const install = (file, home) =>
  execFileSync(file, ["/S", "/N", `/D=${home}`], { windowsVerbatimArguments: true, stdio: "pipe" });
const list = (home) => readFileSync(join(home, "installed.txt"), "utf8").split("\n").sort();

const home = join(work, "Rune");
const whole = join(work, "Whole");
install(from, home);
install(update, home);
install(to, whole);
const names = list(whole);
if (list(home).join() !== names.join()) throw new Error("Other files than the installer brings");
for (const name of names)
  if (!readFileSync(join(whole, name)).equals(readFileSync(join(home, name))))
    throw new Error(`${name} differs`);
console.log(`the same ${names.length} files as the whole installer makes`);

const kept = join(home, "service/python/python312._pth");
install(from, home);
appendFileSync(kept, "changed");
const before = statSync(join(home, "installed.txt")).mtimeMs;
let refused = false;
try {
  install(update, home);
} catch {
  refused = true;
}
if (!refused || statSync(join(home, "installed.txt")).mtimeMs !== before)
  throw new Error("It changed a copy it does not fit");
if (existsSync(`${home}.new`) || existsSync(`${home}.old`))
  throw new Error("The refused update left a folder behind");
console.log("leaves a changed copy alone\nPASSED");
rmSync(work, { recursive: true, force: true });
