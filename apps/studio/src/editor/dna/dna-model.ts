import {
  forEachTokenRef,
  type RuneDocument,
  type TokenGroup,
  type VisualDNA,
} from "@rune/document";
import { contrastRatio } from "@rune/presets";

export const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/;

/** A valid token key derived from free text, unique within `existing`. */
export function uniqueKey(existing: Record<string, unknown>, base: string): string {
  const cleaned = base
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^[^a-zA-Z]+/, "")
    .slice(0, 40);
  const stem = cleaned || "token";
  if (!Object.hasOwn(existing, stem)) return stem;
  for (let i = 2; i < 1000; i++) {
    const k = `${stem}-${i}`;
    if (!Object.hasOwn(existing, k)) return k;
  }
  return `${stem}-${Date.now() % 100000}`;
}

export interface TokenUses {
  count: number;
  /** Human labels, deduplicated, capped for display. */
  where: string[];
}

/** Where a token is referenced: node styles/motion, vectors, illustration palette, text styles. */
export function tokenUses(doc: RuneDocument, path: string): TokenUses {
  const labels = new Map<string, number>();
  let count = 0;
  const bump = (label: string) => {
    count++;
    labels.set(label, (labels.get(label) ?? 0) + 1);
  };
  forEachTokenRef(doc, (ref, where) => {
    if (ref.token !== path) return;
    if (where.kind === "node") {
      const node = doc.nodes[where.nodeId];
      bump(node ? (node.name ?? `${node.type} element`) : "an element");
    } else if (where.kind === "vector") {
      const asset = doc.assets[where.assetId];
      bump(`vector “${asset?.name ?? where.assetId}”`);
    } else bump("illustration palette");
  });
  if (path.startsWith("font.")) {
    const key = path.slice(5);
    for (const [name, t] of Object.entries(doc.dna.text))
      if (t.font === key) bump(`text style “${name}”`);
  }
  const where = [...labels].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label)).slice(0, 12);
  return { count, where };
}

const ROLE_ALIASES: Record<string, string[]> = {
  bg: ["bg", "background"],
  text: ["text", "foreground"],
  muted: ["muted"],
  accent: ["accent", "primary"],
  "on-accent": ["on-accent", "onAccent"],
};

/** The colour token acting as a role: by `role` field first, then by conventional key. */
export function colorForRole(dna: VisualDNA, role: string): string | undefined {
  for (const t of Object.values(dna.color)) if (t.role === role) return t.value;
  for (const alias of ROLE_ALIASES[role] ?? [role]) {
    const t = Object.hasOwn(dna.color, alias) ? dna.color[alias] : undefined;
    if (t) return t.value;
  }
  return undefined;
}

export interface ContrastBadge {
  id: string;
  label: string;
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  ok: boolean;
}

const PAIRS = [
  { id: "text-bg", label: "Text on background", fg: "text", bg: "bg", min: 4.5 },
  { id: "onaccent-accent", label: "On-accent on accent", fg: "on-accent", bg: "accent", min: 4.5 },
  { id: "muted-bg", label: "Muted on background", fg: "muted", bg: "bg", min: 3 },
] as const;

/** Contrast results for the three key pairs; pairs whose roles are missing are omitted. */
export function contrastBadges(dna: VisualDNA): ContrastBadge[] {
  const out: ContrastBadge[] = [];
  for (const p of PAIRS) {
    const fg = colorForRole(dna, p.fg);
    const bg = colorForRole(dna, p.bg);
    if (!fg || !bg) continue;
    try {
      const ratio = contrastRatio(fg, bg);
      out.push({ id: p.id, label: p.label, fg, bg, ratio, min: p.min, ok: ratio >= p.min });
    } catch {
      // Unparseable colour (e.g. 8-digit hex with alpha): no badge rather than a wrong one.
    }
  }
  return out;
}

export const GROUP_LABEL: Record<TokenGroup, string> = {
  color: "colour",
  space: "spacing",
  radius: "radius",
  shadow: "shadow",
  font: "font",
  text: "text style",
  duration: "duration",
  easing: "easing",
};

export const sortedByValue = (table: Record<string, number>): string[] =>
  Object.keys(table).sort((a, b) => (table[a] ?? 0) - (table[b] ?? 0));

/**
 * A kit can name an uploaded font this project does not hold. Those fonts fall back to an
 * installed font of the same name instead of failing the whole kit.
 */
export function portableFonts(dna: VisualDNA, assets: RuneDocument["assets"]) {
  const missing: string[] = [];
  const font = Object.fromEntries(
    Object.entries(dna.font).map(([key, value]) => {
      if (value.source !== "asset" || (value.assetId && assets[value.assetId]?.kind === "font")) {
        return [key, value];
      }
      missing.push(value.family);
      const { assetId: _assetId, ...rest } = value;
      return [key, { ...rest, source: "system" as const }];
    }),
  );
  return { dna: { ...dna, font }, missing };
}
