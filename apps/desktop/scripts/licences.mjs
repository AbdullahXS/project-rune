/**
 * The licences of what the Windows app brings along, as their authors ask. Python's own and those of
 * its packages lie beside their files, the fonts' in fonts/, the interface's in licenses.md of the
 * built studio; the rest is written here.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const POSTGRESQL = `PostgreSQL Database Management System
(also known as Postgres, formerly known as Postgres95)

Portions Copyright (c) 1996-2024, The PostgreSQL Global Development Group

Portions Copyright (c) 1994, The Regents of the University of California

Permission to use, copy, modify, and distribute this software and its
documentation for any purpose, without fee, and without a written agreement
is hereby granted, provided that the above copyright notice and this
paragraph and the following two paragraphs appear in all copies.

IN NO EVENT SHALL THE UNIVERSITY OF CALIFORNIA BE LIABLE TO ANY PARTY FOR
DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, INCLUDING
LOST PROFITS, ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
DOCUMENTATION, EVEN IF THE UNIVERSITY OF CALIFORNIA HAS BEEN ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.

THE UNIVERSITY OF CALIFORNIA SPECIFICALLY DISCLAIMS ANY WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS FOR A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS
ON AN "AS IS" BASIS, AND THE UNIVERSITY OF CALIFORNIA HAS NO OBLIGATIONS TO
PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
`;

const NAMES = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;

/** Every Rust package that ends up in the app for `system`, with the licence texts it carries. */
export function rust(root, system) {
  const manifest = join(root, "apps/desktop/src-tauri/Cargo.toml");
  const meta = JSON.parse(
    execFileSync(
      "cargo",
      [
        ...["metadata", "--format-version", "1", "--locked"],
        ...["--filter-platform", system, "--manifest-path", manifest],
      ],
      { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] },
    ),
  );
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const used = new Set();
  const queue = [meta.resolve.root];
  while (queue.length) {
    const id = queue.pop();
    if (used.has(id)) continue;
    used.add(id);
    // Tools that only build or test the app are not part of it.
    for (const d of nodes.get(id).deps)
      if (d.dep_kinds.some((k) => k.kind === null)) queue.push(d.pkg);
  }
  used.delete(meta.resolve.root);
  const texts = new Map();
  const list = [];
  for (const p of meta.packages.filter((p) => used.has(p.id))) {
    // Its known fault is ignored in src-tauri/.cargo/audit.toml because it is not in the app.
    if (p.name === "zbus") throw new Error("zbus is in the app: see .cargo/audit.toml");
    list.push(`${p.name} ${p.version}: ${p.license ?? "see its text"} ${p.repository ?? ""}`);
    const folder = dirname(p.manifest_path);
    for (const file of readdirSync(folder, { withFileTypes: true })) {
      if (!file.isFile() || !NAMES.test(file.name)) continue;
      const text = readFileSync(join(folder, file.name), "utf8").replaceAll("\r\n", "\n").trim();
      texts.set(text, [...(texts.get(text) ?? []), `${p.name} ${p.version}`]);
    }
  }
  const parts = [...texts].map(([text, by]) => `${"=".repeat(80)}\n${by.join(", ")}\n\n${text}\n`);
  return { count: list.length, text: `${list.sort().join("\n")}\n\n${parts.join("\n")}` };
}

export function writeLicences(root, out) {
  const folder = join(out, "licences");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "PostgreSQL.txt"), POSTGRESQL);
  const crates = rust(root, "x86_64-pc-windows-msvc");
  writeFileSync(join(folder, "Rust packages.txt"), crates.text);
  copyFileSync(join(root, "THIRD_PARTY_LICENSES.md"), join(folder, "Icons and more.md"));
  return crates.count;
}
