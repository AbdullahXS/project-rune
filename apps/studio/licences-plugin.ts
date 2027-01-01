import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin, Rolldown } from "vite";

const COPIED = new URL("../../THIRD_PARTY_LICENSES.md", import.meta.url);
/** The folder of the package a module belongs to: the last one, where packages lie in packages. */
const PACKAGE = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/;
const TEXTS = /^(licen[cs]e|copying|copyright|notice)/i;

function section(folder: string): [name: string, text: string] {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((file) => file.isFile() && TEXTS.test(file.name))
    .map((file) => readFileSync(join(folder, file.name), "utf8").trim());
  const title = `${name} ${version}`;
  return [title, [`## ${title} (${license ?? "see its text"})`, ...texts].join("\n\n")];
}

/**
 * Writes `licenses.md`: every package in the built files with the texts its authors ask for, and what
 * was copied into Rune's own files. Vite's own list leaves out the packages that only workers use.
 */
export function licences(): { page: Plugin; worker: Plugin } {
  const folders = new Set<string>();
  const collect = (bundle: Rolldown.OutputBundle) => {
    for (const file of Object.values(bundle)) {
      if (file.type !== "chunk") continue;
      for (const id of file.moduleIds) {
        const folder = PACKAGE.exec(id.replace(/^\0/, ""))?.[0];
        if (folder) folders.add(folder);
      }
    }
  };
  return {
    worker: {
      name: "rune-licences-worker",
      apply: "build",
      generateBundle: (_options, bundle) => collect(bundle),
    },
    page: {
      name: "rune-licences",
      apply: "build",
      generateBundle(_options, bundle) {
        // Workers are finished by now.
        collect(bundle);
        const sections = new Map([...folders].map(section));
        const listed = [...sections].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, text]) => text);
        this.emitFile({
          type: "asset",
          fileName: "licenses.md",
          source: `# Licences\n\nWhat Rune is made with.\n\n${listed.join("\n\n")}\n\n${readFileSync(COPIED, "utf8")}`,
        });
      },
    },
  };
}
