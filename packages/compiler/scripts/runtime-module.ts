import { stripTypeScriptTypes } from "node:module";

/** TypeScript source to a module that holds the same code as plain JavaScript text. */
export function runtimeModule(source: string): string {
  const code = stripTypeScriptTypes(source)
    .replace(/\/\*\*[\s\S]*?\*\//g, "")
    .replace(/^export (?=function|const)/gm, "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "" && line !== ";" && !line.startsWith("//"))
    .join("\n");
  if (/^(?:import|export)\b/m.test(code)) throw new Error("The runtime must not import anything");
  return `// Made from runtime.ts by \`pnpm --filter @rune/compiler runtime\`. Do not edit.\nexport const RUNTIME_SOURCE = ${JSON.stringify(code)};\n`;
}
