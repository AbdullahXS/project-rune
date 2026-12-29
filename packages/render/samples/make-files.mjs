/**
 * Makes the footage and the sounds of the film Undertow and writes them with their sizes and sums:
 *
 *   node packages/render/samples/make-files.mjs apps/studio/public/samples
 *
 * Both are computed (`harness/undertow-files.ts`); Studio ships the files so that nobody waits.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "../../../apps/studio/node_modules/@playwright/test/index.mjs";
import { createServer } from "../../../apps/studio/node_modules/vite/dist/node/index.js";

const out = resolve(process.argv[2] ?? "");
mkdirSync(out, { recursive: true });
const server = await createServer({
  root: fileURLToPath(new URL("../../../", import.meta.url)),
  configFile: false,
  logLevel: "error",
  server: { host: "127.0.0.1", port: 5198, strictPort: true, watch: null },
  optimizeDeps: { entries: ["packages/render/samples/files.html"] },
});
await server.listen();
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--enable-gpu", "--ignore-gpu-blocklist"],
});
const list = {};
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log(`page: ${e.message}`));
  await page.goto("http://127.0.0.1:5198/packages/render/samples/files.html");
  await page.waitForFunction(() => Boolean(window.make), undefined, { timeout: 90_000 });
  for (const name of await page.evaluate(() => window.make.names)) {
    const [data, extension] = await page.evaluate((n) => window.make.file(n), name);
    const bytes = Buffer.from(data, "base64");
    const file = `undertow-${name}.${extension}`;
    writeFileSync(join(out, file), bytes);
    list[name] = {
      file,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    console.log(name, bytes.length);
  }
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(
  fileURLToPath(new URL("./undertow-stored.ts", import.meta.url)),
  `/** Written by make-files.mjs. */\nexport const UNDERTOW_STORED = ${JSON.stringify(list, null, 2)} as const;\n`,
);
