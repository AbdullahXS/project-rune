/**
 * Fetches real AI models in the Windows app, from a server on this computer:
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:models --exe <copy>/rune.exe --id dev.rune.check [--models <folder>]
 *
 * Without --models it gets the two files of one model from their makers, 14 MB, checked by hash.
 * Only a copy made by build:check asks that server; see SHELVES in src-tauri/src/downloads.rs. The page
 * is told that the models are published, which the app itself only says once they are.
 *
 * Where the app's content policy lets no model run, Rune offers none. The download is then tried by
 * itself, and that nothing of it is on the screen.
 */
import { createHash } from "node:crypto";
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
import { createApp, data, exe, expect, id } from "./app-window.mjs";

const { MODELS } = await import("../../../packages/local-ai/src/models.ts");

if (id === "dev.rune.desktop") throw new Error("Use a copy with data of its own: --id");
if (existsSync(data)) throw new Error(`${data} is there already. Remove it first.`);
const work = mkdtempSync(join(tmpdir(), "rune-models-"));
const given = process.argv.indexOf("--models");
const folder = given > 0 ? process.argv[given + 1] : work;
const model = MODELS.find((m) => m.id === "click");
for (const { name, sha256, origin } of model.files) {
  if (given < 0) {
    const answer = await fetch(origin);
    if (!answer.ok) throw new Error(`${origin}: ${answer.status}`);
    writeFileSync(join(folder, name), Buffer.from(await answer.arrayBuffer()));
  }
  const found = createHash("sha256")
    .update(readFileSync(join(folder, name)))
    .digest("hex");
  if (found !== sha256) throw new Error(`${name} is another file`);
}

const asked = [];
const server = createServer((request, response) => {
  const name = /^\/models-1\/([\w.-]+)$/.exec(request.url)?.[1];
  asked.push(request.url);
  if (!model.files.some((f) => f.name === name)) return response.writeHead(404).end();
  const path = join(folder, name);
  response.writeHead(200, { "content-length": statSync(path).size });
  createReadStream(path).pipe(response);
}).listen(9336, "127.0.0.1");

/** A picture with a bright disc in the middle. */
const picture = (page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const g = canvas.getContext("2d");
    g.fillStyle = "#234";
    g.fillRect(0, 0, 640, 480);
    g.fillStyle = "#f60";
    g.beginPath();
    g.arc(320, 240, 130, 0, 7);
    g.fill();
    return canvas.toDataURL("image/png").split(",")[1];
  });

const app = createApp(exe, work);
let current;
try {
  current = await app.open();
  const { page } = current;
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (what, how) =>
      String(what).endsWith("/models.json")
        ? Promise.resolve(new Response('{"published":true}'))
        : real(what, how);
  });
  await page.reload();
  const able = await page.evaluate(() => {
    try {
      return Boolean(new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])));
    } catch {
      return false;
    }
  });
  await page
    .getByRole("button", { name: /^New project/ })
    .first()
    .click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Uses a model");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "disc.png",
    mimeType: "image/png",
    buffer: Buffer.from(await picture(page), "base64"),
  });
  await page
    .getByRole("button", { name: /^Insert / })
    .first()
    .click();
  await page.frameLocator('iframe[title="Page preview"]').locator("img").click();
  const panel = page.getByRole("region", { name: able ? "AI on this PC" : "Cut-out", exact: true });
  await expect(panel).toBeVisible();

  if (able) {
    await panel.getByRole("button", { name: "Models…" }).click();
    const models = page.getByRole("dialog", { name: "Models on this PC" });
    await models.getByRole("button", { name: `Download ${model.name}` }).click();
    await expect(models.getByRole("button", { name: `Remove ${model.name}` })).toBeVisible({
      timeout: 120_000,
    });
    await page.screenshot({ path: join(work, "models.png") });
    await models.getByRole("button", { name: "Done" }).click();
    await panel.getByRole("button", { name: "Cut out…" }).click();
    const dialog = page.getByRole("dialog", { name: "Cut out" });
    const box = await dialog.getByRole("application").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(dialog.getByRole("button", { name: "Undo" })).toBeEnabled({ timeout: 240_000 });
    await page.screenshot({ path: join(work, "selected.png") });
    await dialog.getByRole("button", { name: "Cut out", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(panel.getByRole("button", { name: "Edit cut-out…" })).toBeVisible();
    console.log("a model was downloaded and cut out what was clicked");
  } else {
    for (const name of ["Remove background", "Enlarge…", "Models…"]) {
      await expect(panel.getByRole("button", { name })).toHaveCount(0);
    }
    await page.screenshot({ path: join(work, "not-offered.png") });
    const kept = await page.evaluate(async (files) => {
      const { invoke, transformCallback } = window.__TAURI_INTERNALS__;
      const shelf = "models";
      for (const { name, sha256, bytes } of files) {
        await invoke("download_fetch", {
          shelf,
          address: `https://github.com/AbdullahXS/project-rune/releases/download/models-1/${name}`,
          sha256,
          bytes,
          progress: `__CHANNEL__:${transformCallback(() => {})}`,
        });
        await invoke("download_keep", { shelf, sha256 });
      }
      return invoke("download_list", { shelf });
    }, model.files);
    const whole = kept.filter((f) => f.whole).map((f) => f.sha256);
    for (const { sha256, name } of model.files) {
      if (!whole.includes(sha256)) throw new Error(`${name} did not arrive`);
    }
    console.log(
      "the models arrive and are checked. The app's policy lets none run, and offers none",
    );
  }
  if (asked.length !== model.files.length) throw new Error(`It asked for ${asked.join(", ")}`);
  const errors = app.errors.filter((e) => !/WebAssembly|wasm-unsafe-eval/.test(e));
  if (errors.length) throw new Error(errors.join("\n"));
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
