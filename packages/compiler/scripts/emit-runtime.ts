/** Writes the interaction runtime as text for exported sites: `pnpm --filter @rune/compiler runtime`. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runtimeModule } from "./runtime-module.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
writeFileSync(
  at("../src/interactive/runtime.generated.ts"),
  runtimeModule(readFileSync(at("../src/interactive/runtime.ts"), "utf8")),
);
console.log("wrote src/interactive/runtime.generated.ts");
