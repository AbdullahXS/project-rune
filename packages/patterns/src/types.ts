import type { NodeSpec, VisualDNA } from "@rune/document";
import type { Art } from "./art.ts";
import type { PictureKey } from "./pictures.ts";

export const PATTERN_CATEGORIES = [
  "navigation",
  "hero",
  "social-proof",
  "features",
  "gallery",
  "team",
  "pricing",
  "faq",
  "cta",
  "contact",
  "footer",
] as const;
export type PatternCategory = (typeof PATTERN_CATEGORIES)[number];

/** A label and where it leads. */
export type Link = readonly [label: string, href: string];

/** Words and pictures that replace a section's sample content. Every field is optional. */
export interface SectionContent {
  brand?: string;
  eyebrow?: string;
  title?: string;
  body?: string;
  primary?: Link;
  secondary?: Link;
  links?: readonly Link[];
  /** Rows of the section's list; what each column means depends on the pattern. */
  items?: readonly (readonly string[])[];
  art?: () => Art;
  arts?: readonly (() => Art)[];
  /** Photographs that come with Rune, for sections made for them. */
  photos?: readonly PictureKey[];
}

/** Turns drawings and icon names into document assets the caller will add. */
export interface AssetSink {
  art(art: Art): string;
  picture?(key: PictureKey): string;
  icon(name: string, ink?: "text" | "muted" | "accent" | "onAccent"): string;
}

export interface PatternContext {
  dna: VisualDNA;
  content?: SectionContent | undefined;
  /** Without a sink, pictures and icons are empty placeholders to fill in. */
  assets?: AssetSink | undefined;
}

export interface PatternDefinition {
  id: string;
  name: string;
  category: PatternCategory;
  description: string;
  keywords: readonly string[];
  /** Returns a fresh section subtree for `node.insert`. No ids: the operation assigns them. */
  build(ctx: PatternContext): NodeSpec;
}
