/**
 * Puts together what the Windows app needs to run its own service on a computer with nothing installed:
 * Python, the backend with its packages, and PostgreSQL. Output: src-tauri/service (not in Git).
 *
 *   pnpm --filter @rune/desktop build:service      (needs `uv`; `tauri build` runs it by itself)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeLicences } from "./licences.mjs";

const PYTHON = {
  url: "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
  sha256: "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3",
};
/** Only for keeping Rune's own files in S3, which the service never does. */
const LEFT_OUT = ["boto3", "s3transfer"];
/** Packages whose authors forgot the licence text in the package: it is kept here, from their source. */
const LICENCE_MISSING = { jsonschema_rs: "jsonschema_rs.txt" };

const root = fileURLToPath(new URL("../../../", import.meta.url));
const backend = join(root, "backend");
const cache = join(root, ".tmp/dl");
const out = join(root, "apps/desktop/src-tauri/service");
const run = (file, args, cwd = root) =>
  execFileSync(file, args, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

mkdirSync(cache, { recursive: true });
const zip = join(cache, "python-embed.zip");
if (!existsSync(zip)) {
  const answer = await fetch(PYTHON.url);
  if (!answer.ok) throw new Error(`${PYTHON.url}: ${answer.status}`);
  writeFileSync(zip, Buffer.from(await answer.arrayBuffer()));
}
const hash = createHash("sha256").update(readFileSync(zip)).digest("hex");
if (hash !== PYTHON.sha256) {
  rmSync(zip);
  throw new Error(`Python's checksum is ${hash}, not the expected one. Nothing was built.`);
}

rmSync(out, { recursive: true, force: true });
const python = join(out, "python");
mkdirSync(python, { recursive: true });
// Windows' own tar reads zip files; another one may come first in PATH.
run(join(process.env.SystemRoot, "System32/tar.exe"), ["-xf", zip, "-C", python]);
// The only folders this Python looks in: nothing installed on the computer can get in its way.
writeFileSync(
  join(python, "python312._pth"),
  "python312.zip\n.\n..\\site.zip\n..\\site\n..\\backend\n",
);

const wanted = join(cache, "service-requirements.txt");
writeFileSync(
  wanted,
  run("uv", ["export", "--frozen", "--no-dev", "--group", "local", "--no-emit-project"], backend),
);
const site = join(out, "site");
run("uv", [
  ...["pip", "install", "--quiet", "--no-config", "--no-build", "--require-hashes", "--no-deps"],
  ...[
    "--link-mode",
    "copy",
    "--python-version",
    "3.12",
    "--python-platform",
    "x86_64-pc-windows-msvc",
  ],
  ...["--target", site, "-r", wanted],
]);
for (const name of readdirSync(site)) {
  if (LEFT_OUT.some((p) => name === p || name.startsWith(`${p}-`)) || name === "bin")
    rmSync(join(site, name), { recursive: true });
}
rmSync(join(site, "pgserver/pginstall/include"), { recursive: true, force: true });
// Descriptions of every Amazon service. Sending exports to a customer's bucket only signs requests.
rmSync(join(site, "botocore/data"), { recursive: true, force: true });

for (const part of ["app", "migrations", "alembic.ini"]) {
  cpSync(join(backend, part), join(out, "backend", part), {
    recursive: true,
    filter: (path) => !path.includes("__pycache__"),
  });
}

// Read by service_current.py, so that no installer is made with older packages than the lock file names.
writeFileSync(
  join(out, "backend/uv.lock.sha256"),
  `${createHash("sha256")
    .update(readFileSync(join(backend, "uv.lock")))
    .digest("hex")}\n`,
);

// PostgreSQL and some packages need Microsoft's C++ runtime, which a new computer may not have.
const postgres = join(site, "pgserver/pginstall/bin");
for (const dll of ["vcruntime140.dll", "vcruntime140_1.dll"])
  if (!existsSync(join(postgres, dll))) cpSync(join(python, dll), join(postgres, dll));
const lacking = readdirSync(out, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(pyd|dll|exe)$/i.test(f.name))
  .map((f) => join(f.parentPath, f.name))
  .filter((f) => /msvcp140\w*\.dll/i.test(readFileSync(f, "latin1")));
if (lacking.length)
  throw new Error(`These need msvcp140.dll, which must then be added here: ${lacking.join(", ")}`);

for (const [name, file] of Object.entries(LICENCE_MISSING))
  for (const folder of readdirSync(site))
    if (folder.startsWith(`${name}-`) && folder.endsWith(".dist-info"))
      cpSync(join(root, "apps/desktop/licences", file), join(site, folder, "LICENSE"));
requireLicences();
run(join(python, "python.exe"), [join(root, "apps/desktop/scripts/pack-service.py"), out]);
run(join(python, "python.exe"), [
  "-c",
  "import app.local, app.local_backup, app.main, pgserver, uvicorn",
]);

const crates = writeLicences(root, out);
console.log(`licences: ${crates} Rust packages, PostgreSQL, Python and its packages`);

const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const bytes = files.reduce((sum, f) => sum + statSync(join(f.parentPath, f.name)).size, 0);
console.log(`service ready: ${files.length} files, ${Math.round(bytes / 1e6)} MB`);

/** The licences go into the packed site with their packages. */
function requireLicences() {
  const bare = readdirSync(site)
    .filter((name) => name.endsWith(".dist-info"))
    .filter(
      (name) =>
        !readdirSync(join(site, name), { recursive: true }).some((f) =>
          /(^|[\\/])(licen[cs]e|copying|notice)/i.test(f),
        ),
    );
  if (bare.length) throw new Error(`These bring no licence text: ${bare.join(", ")}`);
}
