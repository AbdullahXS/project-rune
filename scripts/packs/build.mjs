/**
 * Builds content packs from the lists in lists/, and enters them in the list Studio shows:
 *
 *   node scripts/packs/build.mjs --to <folder outside the repository> [pack ...]
 *
 * Needs `pnpm install`. A pack is built again byte for byte as long as its downloads are kept. It is
 * entered as not published: set `published` in apps/studio/public/packs/list.json only once the
 * archive can be downloaded from the address beside it. How to publish: docs/developers/packs.md
 */
import { openAsBlob } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openPack, previewType, verifyPack } from "../../apps/studio/src/stock/packs/archive.ts";
import { CatalogueSchema } from "../../apps/studio/src/stock/packs/catalogue.ts";
import { dayOf, hashOf, useFolder } from "./fetch.mjs";
import { SOURCES } from "./sources.mjs";
import { writeArchive } from "./zip.mjs";

const { values, positionals } = parseArgs({
  options: { to: { type: "string" } },
  allowPositionals: true,
});
if (!values.to) throw new Error("--to <folder> is needed");
const to = resolve(values.to);
const repository = fileURLToPath(new URL("../../", import.meta.url));
if (join(to, "/").toLowerCase().startsWith(repository.toLowerCase()))
  throw new Error("Packs do not belong in the repository");
const lists = new URL("./lists/", import.meta.url);
const shown = new URL("../../apps/studio/public/packs/list.json", import.meta.url);
const EXAMPLES = 5;
const RELEASES = "https://github.com/AbdullahXS/project-rune/releases/download";
useFolder(join(to, "sources"));
await mkdir(join(to, "built"), { recursive: true });

const slug = (text) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);

async function build(id) {
  const list = JSON.parse(await readFile(new URL(`${id}.json`, lists), "utf8"));
  const files = new Map();
  const add = async (path) => {
    const sha256 = await hashOf(path);
    const { size } = await stat(path);
    files.set(sha256, { name: `files/${sha256}`, path });
    return { sha256, bytes: size };
  };
  const items = [];
  const failed = [];
  for (const [n, entry] of list.items.entries()) {
    const what = entry.name ?? entry.title ?? entry.id;
    try {
      const got = await SOURCES[entry.from].get(entry);
      const name = entry.name ?? got.name;
      const tags = [...new Set([...(entry.tags ?? []), ...(got.tags ?? [])])]
        .map((tag) => tag.toLowerCase().slice(0, 40))
        .slice(0, 24);
      items.push({
        id: slug(`${entry.kind}-${name}`),
        kind: entry.kind,
        name,
        tags,
        author: got.author,
        licence: got.licence,
        source: got.source,
        retrieved: await dayOf(got.path),
        file: await add(got.path),
        ...(got.preview && { preview: await add(got.preview) }),
        ...(got.licenceText && { licenceText: await add(got.licenceText) }),
      });
      if (process.stdout.isTTY || n % 10 === 9)
        console.log(`${n + 1}/${list.items.length} ${what}`);
    } catch (error) {
      failed.push(`${what}: ${error.message}`);
      console.error(`FAILED ${failed.at(-1)}`);
    }
  }
  if (failed.length) throw new Error(`${id} was not built: ${failed.length} items failed`);
  // "Red Brick 01" is only numbered at its source, unless there is a second one here.
  const plain = (name) => name.replace(/ 0*\d+$/, "");
  for (const [n, item] of items.entries()) {
    if (list.items[n].name) continue;
    const name = plain(item.name);
    if (items.some((i) => i !== item && i.kind === item.kind && plain(i.name) === name)) continue;
    item.name = name;
    item.id = slug(`${item.kind}-${name}`);
  }

  let bytes = 0;
  for (const { path } of files.values()) bytes += (await stat(path)).size;
  const manifest = { format: 1, id, version: list.version, name: list.name, bytes, items };
  const part = join(to, "built", `${id}.part`);
  await writeArchive(part, [
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest)) },
    ...files.values(),
  ]);
  // Read back with Studio's own reader, which trusts nothing.
  await verifyPack(await openPack(await openAsBlob(part)));
  const file = `${id}-${list.version}.runepack`;
  const path = join(to, "built", file);
  await rm(path, { force: true });
  await rename(part, path);

  const contents = {};
  const pictures = fileURLToPath(new URL(`${id}/`, shown));
  await rm(pictures, { recursive: true, force: true });
  const examples = [];
  for (let n = 0; n < EXAMPLES; n++) {
    const { name, preview } = items[Math.floor(((n + 0.5) * items.length) / EXAMPLES)];
    const small = preview && files.get(preview.sha256).path;
    if (!small) {
      examples.push({ name });
      continue;
    }
    const bytes = await readFile(small);
    const ending = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
    const picture = `${id}/${n}.${ending[previewType(bytes)] ?? "svg"}`;
    await mkdir(pictures, { recursive: true });
    await writeFile(new URL(picture, shown), bytes);
    examples.push({ name, picture });
  }
  for (const { kind } of items) contents[kind] = (contents[kind] ?? 0) + 1;
  return {
    id,
    version: list.version,
    name: list.name,
    url: `${RELEASES}/packs/${file}`,
    bytes: (await stat(path)).size,
    sha256: await hashOf(path),
    published: false,
    contents,
    licences: [...new Set(items.map((i) => i.licence))].sort(),
    sources: [...new Set(list.items.map((i) => SOURCES[i.from].name))].sort(),
    examples,
  };
}

const all = (await readdir(lists)).map((name) => name.replace(/\.json$/, ""));
let problems = 0;
for (const id of positionals.length ? positionals : all) {
  try {
    const entry = await build(id);
    const list = JSON.parse(await readFile(shown, "utf8"));
    const before = list.packs.find((p) => p.id === id);
    // The same archive keeps its place in public; a changed one has to be published again.
    if (before?.sha256 === entry.sha256) entry.published = before.published;
    list.packs = [...list.packs.filter((p) => p.id !== id), entry].sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );
    CatalogueSchema.parse(list);
    await writeFile(shown, `${JSON.stringify(list, null, 2)}\n`);
    console.log(`${entry.name}: ${(entry.bytes / 1e6).toFixed(1)} MB, ${entry.sha256}`);
  } catch (error) {
    problems++;
    console.error(error.message);
  }
}
process.exitCode = problems ? 1 : 0;
