import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/** Large and only for some people: kept when first used, not fetched with the application. */
const LATER = /\/ort-wasm[^/]*\.wasm$/;

/** Emits `sw.js` with the list of built files, versioned by their contents. */
export function serviceWorker(): Plugin {
  return {
    name: "rune-service-worker",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const template = readFileSync(new URL("./src/offline/sw.js", import.meta.url), "utf8");
      const names = Object.keys(bundle)
        .filter((name) => !name.endsWith(".map"))
        .sort();
      const hash = createHash("sha256").update(template);
      for (const name of names) {
        const item = bundle[name]!;
        hash.update(name).update(item.type === "chunk" ? item.code : item.source);
      }
      // Files in public/ are copied as they are and never appear in the bundle.
      const publicDir = fileURLToPath(new URL("./public/", import.meta.url));
      const copied = existsSync(publicDir)
        ? readdirSync(publicDir, { recursive: true, encoding: "utf8" })
            .map((name) => name.replaceAll("\\", "/"))
            .filter((name) => statSync(publicDir + name).isFile())
            .sort()
        : [];
      for (const name of copied) hash.update(name).update(readFileSync(publicDir + name));
      const files = [
        ...new Set(["/index.html", ...[...names, ...copied].map((name) => `/${name}`)]),
      ];
      const later = files.filter((name) => LATER.test(name));
      const version = hash.digest("hex").slice(0, 16);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template
          .replace("__VERSION__", version)
          .replace("self.__FILES__", JSON.stringify(files.filter((name) => !LATER.test(name))))
          .replace("self.__LATER__", JSON.stringify(later)),
      });
    },
  };
}
