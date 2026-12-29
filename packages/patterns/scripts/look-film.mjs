/**
 * Draws frames of ready-made films with the real compositor, to be looked at:
 *
 *   node packages/patterns/scripts/look-film.mjs <folder> <id or part*> ... [--size reel] [--frames 8]
 *
 * `materials*` draws every ready material of the 3D menu.
 *
 * Needs `pnpm install`, a browser of Playwright and, for scenes in 3D, a graphics chip.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "../../../apps/studio/node_modules/@playwright/test/index.mjs";
import { createServer } from "../../../apps/studio/node_modules/vite/dist/node/index.js";
import { FILM_ENTRIES } from "../src/catalog.ts";
import { LAYER_PARTS, SCENE_PARTS } from "../src/film/parts.ts";
import { MATERIAL_SHEETS } from "./film/materials.ts";

const { values, positionals } = parseArgs({
  options: {
    size: { type: "string" },
    frames: { type: "string", default: "8" },
    at: { type: "string" },
  },
  allowPositionals: true,
});
const [folder, ...wanted] = positionals;
if (!folder || !wanted.length) throw new Error("A folder and at least one film are needed");
const out = resolve(folder);
mkdirSync(out, { recursive: true });
const root = fileURLToPath(new URL("../../../", import.meta.url));
const fontDir = join(root, "apps/desktop/src-tauri/fonts");
const fonts = JSON.parse(readFileSync(join(fontDir, "index.json"), "utf8"));

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { host: "127.0.0.1", port: 5197, strictPort: true, watch: null },
  optimizeDeps: { entries: ["packages/patterns/scripts/film/index.html"] },
  plugins: [
    {
      name: "look-fonts",
      configureServer(s) {
        s.middlewares.use("/look-fonts", (req, res) => {
          const { pathname, searchParams } = new URL(req.url, "http://x");
          const family = searchParams.get("family");
          if (family) {
            res.setHeader("content-type", "text/css");
            res.end(
              Object.values(fonts[family] ?? {})
                .join("")
                .replaceAll(/url\((?!https?:)([^)]+)\)/g, "url(/look-fonts/$1)"),
            );
            return;
          }
          const file = join(fontDir, pathname);
          if (!existsSync(file)) return res.writeHead(404).end();
          createReadStream(file).pipe(res);
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log(`page: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && console.log(`console: ${m.text()}`));
  await page.goto("http://127.0.0.1:5197/packages/patterns/scripts/film/index.html");
  await page.waitForFunction(() => Boolean(window.film), undefined, { timeout: 90_000 });
  for (const { id } of [...FILM_ENTRIES, ...LAYER_PARTS, ...SCENE_PARTS, ...MATERIAL_SHEETS]) {
    if (!wanted.some((w) => id === w || (w.endsWith("*") && id.startsWith(w.slice(0, -1)))))
      continue;
    try {
      const info = await page.evaluate(([i, s]) => window.film.open(i, s), [id, values.size]);
      console.log(
        `${id} ${info.width}×${info.height}${info.missing.length ? ` missing ${info.missing}` : ""}`,
      );
      const n = Number(values.frames);
      const times =
        values.at?.split(",").map(Number) ??
        Array.from({ length: n }, (_, i) => ((i + 0.6) / n) * info.seconds);
      for (const t of times) {
        const png = await page.evaluate(
          ([c, at, k]) => window.film.still(c, at, k),
          [info.comp, t, 640 / Math.max(info.width, info.height)],
        );
        const name = `${id}${values.size ? `~${values.size}` : ""}~${t.toFixed(2).padStart(5, "0")}.png`;
        writeFileSync(join(out, name), Buffer.from(png, "base64"));
      }
    } catch (error) {
      console.log(`${id} FAILED ${error.message}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
