/**
 * Fetches the fonts Rune's designs start from, so the Windows app shows them without the internet.
 * Run by hand when `packages/presets/src/typography.ts` gains a family; the result is in Git.
 *
 * Latin letters come with the app. Google's rules for other alphabets are kept as they are: a browser
 * loads those files only when a design uses such letters.
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TYPE_PAIRINGS } from "../../../packages/presets/src/typography.ts";

const out = fileURLToPath(new URL("../src-tauri/fonts/", import.meta.url));
const BUNDLED = new Set(["latin", "latin-ext"]);
// Google answers with the compact format only to a current browser.
const headers = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
};
const get = async (url) => {
  const answer = await fetch(url, { headers });
  if (answer.ok) return answer;
  if (answer.status === 400 || answer.status === 404) return null;
  throw new Error(`${url}: ${answer.status}`);
};

const families = new Set(["Inter", "JetBrains Mono"]);
for (const p of TYPE_PAIRINGS)
  for (const f of [p.display, p.body, p.mono]) if (f) families.add(f.family);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const index = {};
const files = new Map();
const licences = [];
let bytes = 0;
const one = async (family) => {
  const slug = family.toLowerCase().replaceAll(" ", "");
  const weights = {};
  for (let weight = 100; weight <= 900; weight += 100) {
    const name = family.replaceAll(" ", "+");
    const answer = await get(
      `https://fonts.googleapis.com/css2?family=${name}:wght@${weight}&display=swap`,
    );
    if (!answer) continue;
    let css = "";
    for (const [, subset, rule] of (await answer.text()).matchAll(
      /\/\* ([\w-]+) \*\/\s*(@font-face \{[^}]*\})/g,
    )) {
      const url = /https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/.exec(rule)[0];
      if (!BUNDLED.has(subset)) {
        css += `${rule}\n`;
        continue;
      }
      if (!files.has(url)) {
        const data = Buffer.from(await (await get(url)).arrayBuffer());
        const file = `${slug}-${createHash("sha256").update(data).digest("hex").slice(0, 10)}.woff2`;
        files.set(url, file);
        writeFileSync(join(out, file), data);
        bytes += data.length;
      }
      css += `${rule.replace(url, files.get(url))}\n`;
    }
    if (!css.includes(slug)) throw new Error(`No Latin letters for ${family} ${weight}`);
    weights[weight] = css.replace(/\s*\n\s*/g, "");
  }
  if (!Object.keys(weights).length) throw new Error(`Google has no ${family}`);
  const licence = await get(
    `https://raw.githubusercontent.com/google/fonts/main/ofl/${slug}/OFL.txt`,
  );
  if (!licence) throw new Error(`No open licence found for ${family}`);
  licences.push(`${family}\n\n${(await licence.text()).trim()}\n`);
  index[family] = weights;
};
const queue = [...families].sort();
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) await one(f);
  }),
);
const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(join(out, "index.json"), `${JSON.stringify(sorted, null, 1)}\n`);
writeFileSync(join(out, "LICENSES.txt"), `${licences.sort().join(`\n${"-".repeat(60)}\n\n`)}`);
console.log(`${families.size} families, ${files.size} files, ${(bytes / 1e6).toFixed(1)} MB`);
