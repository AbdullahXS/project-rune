/**
 * Makes the Windows installer from the built app: rune.exe, the service and the fonts, packed behind
 * the program in ../setup, which unpacks them on several cores at once.
 *
 *   node scripts/build-setup.mjs        (after `tauri build --no-bundle`; needs Rust)
 *
 * It makes two. Both bring Microsoft's installer of WebView2 for the few computers that lack it: the
 * small one that downloads it, or the whole of it, for computers without internet.
 */
import { execFileSync } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { compress, writePackage } from "./setup-format.mjs";
import { sign, signs } from "./sign.mjs";

/** Microsoft's addresses for the newest ones; what comes is checked by its signature. */
const EDITIONS = [
  {
    end: "setup",
    name: "webview2-online.exe",
    url: "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
  },
  {
    end: "offline-setup",
    name: "webview2-offline-x64.exe",
    url: "https://go.microsoft.com/fwlink/?linkid=2124701",
  },
];

const desktop = fileURLToPath(new URL("../", import.meta.url));
const tauri = join(desktop, "src-tauri");
const cache = join(desktop, "../../.tmp/dl");
const release = join(tauri, "target/release");
/** For check-update.mjs, which packs a pretended newer version: --exe, --version, --out. */
const option = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const version =
  option("--version") ?? JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8")).version;

/** Throws unless Windows finds the file unchanged and signed by Microsoft. */
function requireMicrosoft(file) {
  const said = execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      "$s = Get-AuthenticodeSignature -LiteralPath $env:RUNE_FILE; $s.Status; $s.SignerCertificate.Subject",
    ],
    { env: { ...process.env, RUNE_FILE: file, PSModulePath: "" }, encoding: "utf8" },
  );
  if (!/^Valid\s/.test(said) || !/O=Microsoft Corporation/.test(said))
    throw new Error(`${file} is not signed by Microsoft: ${said}`);
}

// Before anything is built: the service in the installer has to be that of today's backend.
execFileSync(
  join(tauri, "service/python/python.exe"),
  [
    join(desktop, "scripts/service_current.py"),
    join(tauri, "service"),
    join(desktop, "../../backend"),
  ],
  { stdio: "inherit" },
);
mkdirSync(cache, { recursive: true });
for (const edition of EDITIONS) {
  edition.webview = join(cache, edition.name);
  if (!existsSync(edition.webview)) {
    const answer = await fetch(edition.url);
    if (!answer.ok) throw new Error(`${edition.url}: ${answer.status}`);
    await pipeline(answer.body, createWriteStream(`${edition.webview}.part`));
    renameSync(`${edition.webview}.part`, edition.webview);
  }
  requireMicrosoft(edition.webview);
}

const target = join(tauri, "target/setup");
execFileSync("cargo", ["build", "--release", "--locked"], {
  cwd: join(desktop, "setup"),
  env: { ...process.env, CARGO_TARGET_DIR: target },
  stdio: "inherit",
});
const program = readFileSync(join(target, "release/rune-setup.exe"));

const files = [{ path: "rune.exe", from: option("--exe") ?? join(release, "rune.exe") }];
for (const part of ["service", "fonts"])
  for (const f of readdirSync(join(tauri, part), { recursive: true, withFileTypes: true }))
    if (f.isFile()) {
      const from = join(f.parentPath, f.name);
      files.push({ path: relative(tauri, from), from });
    }

// The app itself first: it is what runs after the installation.
sign(files[0].from);
for (const file of files) file.bytes = readFileSync(file.from);
const packed = await compress(files);

const folder = option("--out") ?? join(release, "bundle/setup");
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const mb = (bytes) => Math.round(bytes / 1e6);
for (const edition of option("--out") ? EDITIONS.slice(0, 1) : EDITIONS) await writeSetup(edition);
// This computer has Microsoft's C++ runtime. A new one does not, and there nothing may ask for it.
execFileSync(
  process.execPath,
  [
    join(desktop, "scripts/check-libraries.mjs"),
    ...readdirSync(folder)
      .filter((f) => f.endsWith("-setup.exe"))
      .map((f) => join(folder, f)),
  ],
  { stdio: "inherit" },
);

async function writeSetup({ end, webview }) {
  const file = join(folder, `Rune_${version}_x64-${end}.exe`);
  const bytes = await writePackage(file, {
    program,
    version,
    packed,
    webview,
    toSign: signs,
  });
  sign(file);
  if (!signs) console.log("Not signed: RUNE_SIGN_CERTIFICATE is not set");
  console.log(
    `${file}\n${files.length} files, ${mb(bytes)} MB, of which WebView2 ${mb(statSync(webview).size)} MB`,
  );
}
