/**
 * Adds a real pack in the Windows app, from a server on this computer:
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:packs --exe <copy>/rune.exe --id dev.rune.check [--pack <file>]
 *
 * Without --pack it makes one: a texture of Rune's own and half a minute of noise. Only a copy made by build:check asks that server; see SHELVES in src-tauri/src/downloads.rs. The
 * list of packs is replaced in the page, since the one in the app names published packs alone.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createApp, data, exe, expect, id, root } from "./app-window.mjs";

if (id === "dev.rune.desktop") throw new Error("Use a copy with data of its own: --id");
if (existsSync(data)) throw new Error(`${data} is there already. Remove it first.`);
const work = mkdtempSync(join(tmpdir(), "rune-packs-"));

async function makePack() {
  const { writeZip } = await import("../../studio/src/features/zip.ts");
  const texture = readFileSync(join(root, "apps/studio/public/packs/textures/0.webp"));
  // Noise, so that the pack is as large as it says and can be stopped on the way.
  const sound = randomBytes(30_000_000);
  sound.write("RIFF", 0);
  sound.writeUInt32LE(sound.length - 8, 4);
  sound.write("WAVEfmt ", 8);
  sound.writeUInt32LE(16, 16);
  sound.writeUInt16LE(1, 20); // plain samples
  sound.writeUInt16LE(2, 22); // two channels
  sound.writeUInt32LE(48_000, 24);
  sound.writeUInt32LE(192_000, 28);
  sound.writeUInt16LE(4, 32);
  sound.writeUInt16LE(16, 34);
  sound.write("data", 36);
  sound.writeUInt32LE(sound.length - 44, 40);
  const files = [texture, sound].map((bytes) => ({
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }));
  const item = (kind, name, { bytes, sha256 }) => ({
    id: kind,
    kind,
    name,
    tags: ["check"],
    author: "Rune",
    licence: "CC0-1.0",
    source: "https://github.com/AbdullahXS/project-rune",
    retrieved: "2026-12-29",
    file: { sha256, bytes: bytes.length },
  });
  const manifest = {
    format: 1,
    id: "checked",
    version: "1.0.0",
    name: "Checked pack",
    bytes: texture.length + sound.length,
    items: [
      // The small picture on the shelf, as every published pack has one.
      {
        ...item("texture", "Checked texture", files[0]),
        preview: { sha256: files[0].sha256, bytes: texture.length },
      },
      item("sound", "Checked sound", files[1]),
    ],
  };
  const zip = await writeZip([
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest)) },
    ...files.map(({ bytes, sha256 }) => ({ name: `files/${sha256}`, data: bytes })),
  ]);
  const made = join(work, "checked.runepack");
  writeFileSync(made, Buffer.from(await zip.arrayBuffer()));
  return made;
}
const given = process.argv.indexOf("--pack");
const path = given > 0 ? process.argv[given + 1] : await makePack();
const { size } = statSync(path);
const hash = createHash("sha256");
await pipeline(createReadStream(path), hash);
const name = "Checked pack";
const entry = {
  id: "checked",
  version: "1.0.0",
  name,
  url: "https://github.com/AbdullahXS/project-rune/releases/download/packs/checked.runepack",
  bytes: size,
  sha256: hash.digest("hex"),
  published: true,
  contents: { texture: 1 },
  licences: ["CC0-1.0"],
  sources: ["This computer"],
  examples: [],
};

/** Where each request began. The first stands still on the way, so that it can only be stopped there. */
const asked = [];
const server = createServer((request, response) => {
  const from = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? "")?.[1] ?? 0);
  asked.push(from);
  if (request.url !== "/packs/checked.runepack" || request.headers["user-agent"] !== "Rune") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(from ? 206 : 200, {
    "content-length": size - from,
    ...(from && { "content-range": `bytes ${from}-${size - 1}/${size}` }),
  });
  const file = createReadStream(path, { start: from, highWaterMark: 1 << 20 });
  const first = asked.length === 1;
  let sent = 0;
  file.on("data", (piece) => {
    file.pause();
    sent += piece.length;
    const next = () => {
      if (!first) file.resume();
      // Slowly, or the app would not say how far it is before all of it has come.
      else if (sent < 25e6) setTimeout(() => file.resume(), 100);
    };
    if (response.write(piece)) next();
    else response.once("drain", next);
  });
  file.on("end", () => response.end());
  response.on("close", () => file.destroy());
}).listen(9336, "127.0.0.1");

const app = createApp(exe, work);
let current;
/** Beside the assets: the bar at the top has no room for it in every window. */
const openFind = async (page) => {
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Find", exact: true }).last().click();
};
const openPacks = async () => {
  const { page } = current;
  await page.addInitScript(
    (list) => {
      const real = window.fetch;
      window.fetch = (what, how) =>
        what === "/packs/list.json"
          ? Promise.resolve(new Response(JSON.stringify(list)))
          : real(what, how);
    },
    { packs: [entry] },
  );
  await page.reload();
  const kept = page.getByRole("button", { name: /Uses a pack/ }).first();
  const fresh = page.getByRole("button", { name: /^New project/ }).first();
  await expect(kept.or(fresh).first()).toBeVisible();
  if (await kept.isVisible()) await kept.click();
  else {
    await fresh.click();
    await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Uses a pack");
    await page.getByRole("button", { name: "Create", exact: true }).click();
  }
  await openFind(page);
  const sheet = page.getByRole("dialog", { name: "Find" });
  await sheet.getByRole("button", { name: "Packs" }).click();
  return sheet;
};

try {
  current = await app.open();
  let sheet = await openPacks();
  await sheet.getByRole("button", { name: `Add ${name}` }).click();
  await expect
    // The server above sends slowly on purpose, and a busy machine is slower still.
    .poll(() => sheet.locator("progress").getAttribute("value").then(Number), { timeout: 60_000 })
    .toBeGreaterThan(20e6);
  await sheet.getByRole("button", { name: `Pause ${name}` }).click();
  await expect(sheet.getByRole("button", { name: `Resume ${name}` })).toBeVisible();
  await current.page.screenshot({ path: join(work, "paused.png") });
  await expect(current.page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await current.close();

  current = await app.open();
  sheet = await openPacks();
  await sheet.getByRole("button", { name: `Resume ${name}` }).click();
  const started = Date.now();
  await expect(sheet.getByRole("button", { name: `Remove ${name}` })).toBeVisible({
    timeout: 180_000,
  });
  if (asked.length !== 2 || asked[1] < 20e6) throw new Error(`It asked from ${asked.join(", ")}`);
  console.log(
    `went on from ${(asked[1] / 1e6).toFixed(0)} of ${(size / 1e6).toFixed(0)} MB; there and checked after ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );

  await sheet.getByRole("button", { name: "Textures", exact: true }).click();
  const tiles = sheet.getByRole("region", { name: "From packs" });
  await expect(tiles.locator("img").first()).toBeVisible();
  await current.page.screenshot({ path: join(work, "shelf.png") });
  await tiles
    .getByRole("button", { name: /^Place / })
    .first()
    .click();
  await expect(sheet).toBeHidden();
  const placed = current.page.frameLocator('iframe[title="Page preview"]').locator("img");
  await expect(placed).toHaveCount(1);
  console.log("found on the shelf and placed");

  await openFind(current.page);
  // The app's content policy has to let sounds play which come from a file, as those of a pack do.
  await sheet.getByRole("button", { name: "Sounds", exact: true }).click();
  await sheet.getByRole("button", { name: "Play Checked sound" }).click();
  await current.page.waitForTimeout(500);
  await expect(sheet.getByText("This sound could not be played.")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Packs" }).click();
  await sheet.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(sheet.getByRole("button", { name: `Add ${name}` })).toBeVisible();
  await current.page.reload();
  await expect.poll(() => placed.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  console.log("removed; the placed texture is still there");
  if (app.errors.length) throw new Error(app.errors.join("\n"));
  console.log(`PASSED\n${work}`);
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  console.error("FAILED:", error.message, work);
  process.exitCode = 1;
} finally {
  await current?.close();
  server.close();
  server.closeAllConnections();
  // Only what this run made: it did not exist when it started.
  rmSync(data, { recursive: true, force: true, maxRetries: 10 });
}
