/** The design system for developers: CSS, SCSS, Tailwind and the W3C token format. */
import { exportTokens } from "@rune/compiler";
import type { VisualDNA } from "@rune/document";

type Group = Record<string, { $value: unknown } | string>;

/** `--name: value` pairs of the compiled custom properties. */
const properties = (css: string): [string, string][] =>
  [...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]);

export function tokenFiles(dna: VisualDNA): Map<string, string> {
  const { css, json } = exportTokens(dna);
  const unique = new Map(properties(css));
  const scss = [...unique]
    .map(([name, value]) => `$${name}: ${value.replace(/var\(--([\w-]+)\)/g, "$$$1")};`)
    .join("\n");

  const tokens = JSON.parse(json) as Record<string, Group>;
  const names = (group: string) => Object.keys(tokens[group] ?? {}).filter((k) => k !== "$type");
  // Tailwind 4 reads its theme from custom properties with these prefixes.
  const theme: string[] = [];
  for (const k of names("color")) theme.push(`  --color-${k}: ${dna.color[k]!.value};`);
  for (const k of names("space")) theme.push(`  --spacing-${k}: ${dna.space[k]}px;`);
  for (const k of names("radius")) theme.push(`  --radius-${k}: ${dna.radius[k]}px;`);
  for (const k of names("font")) {
    const f = dna.font[k]!;
    theme.push(`  --font-${k}: "${f.family.replace(/["\\]/g, "")}", ${f.fallback};`);
  }
  for (const k of names("text")) {
    const t = dna.text[k]!;
    theme.push(`  --text-${k}: ${t.size}px;`, `  --text-${k}--line-height: ${t.lineHeight};`);
    theme.push(`  --text-${k}--font-weight: ${t.weight};`);
  }
  return new Map([
    ["tokens.css", css],
    ["tokens.scss", `${scss}\n`],
    ["tailwind.css", `@import "tailwindcss";\n\n@theme {\n${theme.join("\n")}\n}\n`],
    ["tokens.json", json],
  ]);
}
