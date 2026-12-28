import { parseTokenPath, type VisualDNA } from "@rune/document";

/** `color.accent` -> `var(--color-accent)`. Returns null for malformed paths. */
export function tokenVar(path: string): string | null {
  const parsed = parseTokenPath(path);
  return parsed ? `var(--${parsed.group}-${parsed.key})` : null;
}

const sortedEntries = <T>(record: Record<string, T>): [string, T][] =>
  Object.keys(record)
    .sort()
    .map((key) => [key, record[key] as T]);

/** One custom property per token value, in a fixed order. */
export function tokenDeclarations(dna: VisualDNA): string[] {
  const out: string[] = [];
  const add = (name: string, value: string | number) => out.push(`--${name}:${value};`);

  for (const [key, t] of sortedEntries(dna.color)) add(`color-${key}`, t.value);
  for (const [key, n] of sortedEntries(dna.space)) add(`space-${key}`, `${n}px`);
  for (const [key, n] of sortedEntries(dna.radius)) add(`radius-${key}`, `${n}px`);
  for (const [key, layers] of sortedEntries(dna.shadow)) {
    const value = layers
      .map(
        (l) => `${l.inset ? "inset " : ""}${l.x}px ${l.y}px ${l.blur}px ${l.spread}px ${l.color}`,
      )
      .join(", ");
    add(`shadow-${key}`, value);
  }
  for (const [key, f] of sortedEntries(dna.font)) {
    add(`font-${key}`, `"${f.family}", ${f.fallback}`);
  }
  for (const [key, t] of sortedEntries(dna.text)) {
    add(`text-${key}-font`, `var(--font-${t.font})`);
    add(`text-${key}-size`, `${t.size}px`);
    add(`text-${key}-line`, t.lineHeight);
    add(`text-${key}-weight`, t.weight);
    add(`text-${key}-tracking`, `${t.letterSpacing ?? 0}em`);
    add(`text-${key}-transform`, t.transform ?? "none");
  }
  for (const [key, n] of sortedEntries(dna.duration)) add(`duration-${key}`, `${n}ms`);
  for (const [key, e] of sortedEntries(dna.easing)) {
    add(`easing-${key}`, `cubic-bezier(${e.join(", ")})`);
  }
  return out;
}

/** Compile Visual DNA token groups to a `:root{...}` block of custom properties. Deterministic. */
export const compileTokens = (dna: VisualDNA): string =>
  `:root{\n${tokenDeclarations(dna).join("\n")}\n}`;
