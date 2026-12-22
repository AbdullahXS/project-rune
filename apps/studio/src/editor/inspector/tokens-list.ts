import type { TokenGroup, VisualDNA } from "@rune/document";

export interface TokenOption {
  key: string;
  /** Full path, e.g. `color.accent`. */
  path: string;
  /** Short secondary description (value summary). */
  detail: string;
  /** Hex colour for swatches. */
  swatch?: string;
}

const numeric = (g: TokenGroup) => g === "space" || g === "radius";

function describe(
  dna: VisualDNA,
  group: TokenGroup,
  key: string,
): { detail: string; swatch?: string } {
  switch (group) {
    case "color": {
      const v = dna.color[key]?.value ?? "";
      return { detail: v, swatch: v };
    }
    case "space":
    case "radius":
      return { detail: `${dna[group][key]}px` };
    case "shadow": {
      const l = dna.shadow[key]?.[0];
      return { detail: l ? `${l.x} ${l.y} ${l.blur} ${l.spread}` : "" };
    }
    case "font": {
      const f = dna.font[key];
      return { detail: f ? f.family : "" };
    }
    case "text": {
      const t = dna.text[key];
      return { detail: t ? `${t.size}px / ${t.lineHeight} / ${t.weight}` : "" };
    }
    default:
      return { detail: "" };
  }
}

/** Tokens of one group for pickers. Scales (space/radius) are sorted by value, others keep DNA order. */
export function listTokens(dna: VisualDNA, group: TokenGroup): TokenOption[] {
  const entries = Object.keys(dna[group] as Record<string, unknown>).map((key) => ({
    key,
    path: `${group}.${key}`,
    ...describe(dna, group, key),
  }));
  if (numeric(group)) {
    const table = dna[group] as Record<string, number>;
    entries.sort((a, b) => (table[a.key] ?? 0) - (table[b.key] ?? 0));
  }
  return entries;
}

/** `color.accent` -> `accent`. Non-token input returns undefined. */
export function tokenName(ref: unknown): string | undefined {
  if (typeof ref !== "object" || ref === null) return undefined;
  const t = (ref as { token?: unknown }).token;
  if (typeof t !== "string") return undefined;
  const dot = t.indexOf(".");
  return dot > 0 ? t.slice(dot + 1) : t;
}
