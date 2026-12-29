/**
 * Makes a small update out of two installers: only the files that differ. The program itself is always
 * in it. Everything else is taken from the installed version, after a check of each file.
 *
 *   node scripts/make-update.mjs <older setup.exe> <newer setup.exe> <folder for the update>
 */
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { compress, readPackage, writePackage } from "./setup-format.mjs";
import { sign, signs } from "./sign.mjs";

const [older, newer, folder] = process.argv.slice(2);
if (!folder) throw new Error("make-update.mjs <older setup.exe> <newer setup.exe> <folder>");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

const base = readPackage(older);
const had = new Map();
for (const { path, bytes } of base.files()) had.set(path, digest(bytes));
base.close();

const next = readPackage(newer);
if (next.version === base.version) throw new Error(`Both are ${next.version}`);
const changed = [];
const kept = [];
for (const { path, bytes } of next.files()) {
  if (path !== "rune.exe" && had.get(path) === digest(bytes))
    kept.push({ path, size: bytes.length, crc: crc32(bytes) });
  else changed.push({ path, bytes: Buffer.from(bytes) });
}
next.close();

const file = join(folder, `Rune_${next.version}_x64-update-from-${base.version}.exe`);
await writePackage(file, {
  program: next.program,
  version: next.version,
  packed: await compress(changed),
  update: { base: base.version, kept },
  toSign: signs,
});
sign(file);
const mb = (bytes) => (bytes / 1e6).toFixed(1);
console.log(
  `${file}\n${changed.length} files changed, ${kept.length} kept, ${mb(statSync(file).size)} MB instead of ${mb(statSync(newer).size)} MB`,
);
