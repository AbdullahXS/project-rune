/**
 * Every program in the installer must start on a new Windows, which has no C++ runtime of Microsoft's.
 * The computers that build and test Rune do have it, so only reading the files can tell.
 *
 *   node scripts/check-libraries.mjs [<installer> ...]        (without one: those just built)
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackage } from "./setup-format.mjs";

const made = fileURLToPath(new URL("../src-tauri/target/release/bundle/setup/", import.meta.url));
/** Comes with Visual Studio or a separate download, never with Windows. */
const RUNTIME = /^(vcruntime|msvcp|msvcr\d|concrt|vcomp|vccorlib|mfc|atl\d|ucrtbased)/;
/** Where the programs of the service lie: what they load finds its libraries there too. */
const PROGRAMS = ["service/site/pgserver/pginstall/bin", "service/python"];

/** The libraries that Windows loads with a program or library, or null if the file is neither. */
function libraries(b) {
  if (b.length < 64 || b.toString("latin1", 0, 2) !== "MZ") return null;
  const pe = b.readUInt32LE(60);
  if (pe + 24 > b.length || b.toString("latin1", pe, pe + 4) !== "PE\0\0") return null;
  const optional = pe + 24;
  const folders = optional + (b.readUInt16LE(optional) === 0x20b ? 112 : 96);
  const sections = optional + b.readUInt16LE(pe + 20);
  const count = b.readUInt16LE(pe + 6);
  const place = (address) => {
    for (let s = sections; s < sections + count * 40; s += 40) {
      const start = b.readUInt32LE(s + 12);
      if (address >= start && address < start + b.readUInt32LE(s + 16))
        return address - start + b.readUInt32LE(s + 20);
    }
    throw new Error("an address outside the file");
  };
  const found = [];
  // Those needed at the start, and those loaded on first use.
  for (const [folder, size, name] of [
    [1, 20, 12],
    [13, 32, 4],
  ]) {
    const address = b.readUInt32LE(folders + folder * 8);
    if (address === 0) continue;
    for (let at = place(address); b.readUInt32LE(at + name) !== 0; at += size) {
      const text = place(b.readUInt32LE(at + name));
      found.push(b.toString("latin1", text, b.indexOf(0, text)).toLowerCase());
    }
  }
  return found;
}

const files = process.argv.slice(2);
if (files.length === 0)
  files.push(
    ...readdirSync(made)
      .filter((f) => f.endsWith(".exe"))
      .map((f) => join(made, f)),
  );
if (files.length === 0) throw new Error("there is no installer to look at");
let faults = 0;
for (const file of files) {
  const setup = readPackage(file);
  const needs = [["the installer itself", null, libraries(setup.program)]];
  const brought = new Set();
  for (const { path, bytes } of setup.files()) {
    const clean = path.replaceAll("\\", "/").toLowerCase();
    brought.add(clean);
    const list = libraries(bytes);
    if (list) needs.push([path, clean, list]);
  }
  setup.close();
  for (const [name, path, list] of needs) {
    const folders = path === null ? [] : [path.split("/").slice(0, -1).join("/"), ...PROGRAMS];
    const near = path?.startsWith("service/") ? folders : folders.slice(0, 1);
    for (const library of new Set(list)) {
      if (near.some((f) => brought.has(f ? `${f}/${library}` : library))) continue;
      const windows =
        library.startsWith("api-ms-win-") ||
        existsSync(join(process.env.SystemRoot, "System32", library));
      if (windows && !RUNTIME.test(library)) continue;
      console.error(`${name} needs ${library}, which neither Windows nor Rune brings`);
      faults += 1;
    }
  }
  console.log(`${file}: ${needs.length} programs and libraries looked at`);
}
if (faults) process.exit(1);
