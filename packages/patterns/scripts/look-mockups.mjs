/**
 * Draws mock-ups with the real compositor, with pictures of designs on them:
 *
 *   node packages/patterns/scripts/look-mockups.mjs <folder> <designs.json> <id or part*> ... [--at 2,5] [--width 1200]
 *
 * `designs.json` names a picture file for each face: {"phone-stone": {"screen": "C:/…/app.png"}}.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "../../../apps/studio/node_modules/@playwright/test/index.mjs";
import { createServer } from "../../../apps/studio/node_modules/vite/dist/node/index.js";

const { values, positionals } = parseArgs({
  options: {
    at: { type: "string", default: "2.4" },
    width: { type: "string", default: "1200" },
  },
  allowPositionals: true,
});
const [folder, list, ...wanted] = positionals;
if (!folder || !list || !wanted.length)
  throw new Error("A folder, designs and mock-ups are needed");
const out = resolve(folder);
mkdirSync(out, { recursive: true });
const designs = JSON.parse(readFileSync(list, "utf8"));
const files = [];
const urlOf = (path) => {
  if (!existsSync(path)) throw new Error(`No picture ${path}`);
  if (!files.includes(path)) files.push(path);
  return `/design/${files.indexOf(path)}`;
};
const root = fileURLToPath(new URL("../../../", import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { host: "127.0.0.1", port: 5196, strictPort: true, watch: null },
  optimizeDeps: { entries: ["packages/patterns/scripts/film/mockups.html"] },
  plugins: [
    {
      name: "designs",
      configureServer(s) {
        s.middlewares.use("/design", (req, res) => {
          const file = files[Number(req.url.slice(1))];
          if (!file) return res.writeHead(404).end();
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
  await page.goto("http://127.0.0.1:5196/packages/patterns/scripts/film/mockups.html");
  await page.waitForFunction(() => Boolean(window.mock), undefined, { timeout: 90_000 });
  for (const { id, faces } of await page.evaluate(() => window.mock.list())) {
    if (!wanted.some((w) => id === w || (w.endsWith("*") && id.startsWith(w.slice(0, -1)))))
      continue;
    try {
      const given = designs[id] ?? designs["*"];
      const urls = Object.fromEntries(
        faces.map((f) => [f.id, urlOf(given[f.id] ?? Object.values(given)[0])]),
      );
      const start = Date.now();
      const { comp, missing } = await page.evaluate(([i, u]) => window.mock.open(i, u), [id, urls]);
      for (const at of values.at.split(",")) {
        const png = await page.evaluate(
          ([c, t, k]) => window.mock.still(c, t, k),
          [comp, Number(at), Number(values.width) / 1920],
        );
        writeFileSync(join(out, `${id}~${at}.png`), Buffer.from(png, "base64"));
      }
      console.log(`${id} ${Date.now() - start} ms${missing.length ? ` missing ${missing}` : ""}`);
    } catch (error) {
      console.log(`${id} FAILED ${error.message}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
