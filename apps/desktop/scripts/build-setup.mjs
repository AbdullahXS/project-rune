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
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { crc32, deflateRaw, deflateRawSync } from "node:zlib";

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
const BLOCK = 4 * 1024 * 1024;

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

const groups = [];
let room = 0;
for (const file of files) {
  file.bytes = readFileSync(file.from);
  if (file.bytes.length > room) {
    groups.push([]);
    room = BLOCK;
  }
  groups.at(-1).push(file);
  room -= file.bytes.length;
}
const pack = promisify(deflateRaw);
const packed = [];
for (let i = 0; i < groups.length; i += availableParallelism()) {
  const batch = groups.slice(i, i + availableParallelism());
  packed.push(
    ...(await Promise.all(
      batch.map(async (group) => {
        const raw = Buffer.concat(group.map((f) => f.bytes));
        return { group, size: raw.length, crc: crc32(raw), bytes: await pack(raw, { level: 9 }) };
      }),
    )),
  );
}

const folder = option("--out") ?? join(release, "bundle/setup");
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const mb = (bytes) => Math.round(bytes / 1e6);
for (const edition of option("--out") ? EDITIONS.slice(0, 1) : EDITIONS) await writeSetup(edition);

async function writeSetup({ end, webview }) {
  const file = join(folder, `Rune_${version}_x64-${end}.exe`);
  const out = createWriteStream(file);
  const write = (bytes) => new Promise((ok, no) => out.write(bytes, (e) => (e ? no(e) : ok())));
  let at = 0;
  const put = async (bytes) => {
    await write(bytes);
    at += bytes.length;
  };
  await put(program);
  const list = [`V ${version}`];
  for (const block of packed) {
    list.push(`B ${at} ${block.bytes.length} ${block.size} ${block.crc}`);
    for (const f of block.group) list.push(`F ${f.bytes.length} ${f.path}`);
    await put(block.bytes);
  }
  const size = statSync(webview).size;
  list.push(`W ${at} ${size}`);
  for await (const part of createReadStream(webview)) await put(part);
  const index = deflateRawSync(`${list.join("\n")}\n`);
  const tail = Buffer.alloc(24);
  tail.writeBigUInt64LE(BigInt(at), 0);
  tail.writeBigUInt64LE(BigInt(index.length), 8);
  tail.write("RUNEPAK1", 16, "latin1");
  await put(index);
  await put(tail);
  await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
  console.log(`${file}\n${files.length} files, ${mb(at)} MB, of which WebView2 ${mb(size)} MB`);
}
