// Builds each example into one self-contained HTML file in the server's catalogue and records
// its hash. Review the diff of the output before committing: that is the curation step.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const catalogueDir = join(here, "../../../backend/app/extensions");

// No network at all from inside the frame: every API call goes through the host.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:";

const STYLE = `
:root{color-scheme:light dark;font:14px/1.5 system-ui,sans-serif}
body{margin:0;padding:16px}
button,select{font:inherit;padding:6px 12px;margin:0 8px 8px 0;border-radius:8px}
table{border-collapse:collapse;width:100%}
td{padding:6px 8px;border-bottom:1px solid #8884}
.late td{font-weight:600}
ul{list-style:none;padding:0}
li{display:flex;gap:12px;align-items:center;margin:6px 0}
.swatch{display:inline-flex;gap:6px;align-items:center;font-variant-numeric:tabular-nums}
.swatch::before{content:"";width:18px;height:18px;border-radius:5px;background:var(--colour);
border:1px solid #8886}`;

const examples = ["brand-colours", "jobs-due"];
const catalogue = [];

for (const name of examples) {
  const manifest = JSON.parse(
    await readFile(join(here, "../examples", name, "manifest.json"), "utf8"),
  );
  const result = await build({
    configFile: false,
    logLevel: "warn",
    build: {
      write: false,
      minify: false,
      target: "es2023",
      lib: {
        entry: join(here, "../examples", name, "main.ts"),
        formats: ["iife"],
        name: "runeExtension",
      },
    },
  });
  const chunk = [result].flat()[0].output.find((item) => item.type === "chunk");
  // "</script" inside the bundle would end the tag early.
  const script = chunk.code.replaceAll("</script", "<\\/script");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<title>${manifest.name}</title>
<style>${STYLE}</style>
</head>
<body>
<main id="app">Loading…</main>
<script>
${script}</script>
</body>
</html>
`.replaceAll("\r\n", "\n");
  const file = `${manifest.identifier}-${manifest.version}.html`;
  await writeFile(join(catalogueDir, "packages", file), html);
  catalogue.push({
    manifest,
    package: file,
    sha256: createHash("sha256").update(html).digest("hex"),
  });
}

await writeFile(
  join(catalogueDir, "catalogue.json"),
  `${JSON.stringify({ extensions: catalogue }, null, 2)}\n`,
);
