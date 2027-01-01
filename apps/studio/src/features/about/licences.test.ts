// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "vite";
import { afterEach, expect, it } from "vitest";
import { licences } from "../../../licences-plugin.ts";

const root = mkdtempSync(join(tmpdir(), "rune-licences-"));
afterEach(() => rmSync(root, { recursive: true, force: true }));
const put = (name: string, text: string) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
};
const parcel = (name: string, files: Record<string, string>) => {
  const about = { name, version: "1.2.3", license: "MIT", main: "index.js" };
  put(`node_modules/${name}/package.json`, JSON.stringify(about));
  put(`node_modules/${name}/index.js`, `export const say = () => "${name}";`);
  for (const [file, text] of Object.entries(files)) put(`node_modules/${name}/${file}`, text);
};

it("names what the page uses, what only a worker uses, and what was copied into Rune", async () => {
  parcel("on-the-page", { LICENSE: "Copyright Page People" });
  parcel("in-a-worker", { "LICENSE.md": "Copyright Worker People", NOTICE: "With thanks to Ada" });
  parcel("not-used", { LICENSE: "Copyright Nobody" });
  put("index.html", '<script type="module" src="/main.js"></script>');
  put(
    "main.js",
    'import { say } from "on-the-page"; say();\n' +
      'new Worker(new URL("./task.js", import.meta.url), { type: "module" }).postMessage(1);',
  );
  put("task.js", 'import { say } from "in-a-worker"; self.onmessage = () => postMessage(say());');
  const list = licences();
  const made = await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [list.page],
    worker: { format: "es", plugins: () => [list.worker] },
    build: { write: false },
  });
  const files = (Array.isArray(made) ? made : [made]).flatMap((m) =>
    "output" in m ? m.output : [],
  );
  const file = files.find((f) => f.fileName === "licenses.md");
  const text = file?.type === "asset" ? String(file.source) : "";
  expect(text).toContain("on-the-page 1.2.3");
  expect(text).toContain("Copyright Page People");
  expect(text).toContain("in-a-worker 1.2.3");
  expect(text).toContain("Copyright Worker People");
  expect(text).toContain("With thanks to Ada");
  expect(text).not.toContain("not-used");
  // Of icons and code that are part of Rune's own files.
  expect(text).toContain("Phosphor");
});
