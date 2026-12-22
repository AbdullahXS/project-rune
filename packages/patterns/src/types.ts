import type { NodeSpec, VisualDNA } from "@rune/document";

export const PATTERN_CATEGORIES = [
  "navigation",
  "hero",
  "social-proof",
  "features",
  "pricing",
  "faq",
  "cta",
  "contact",
  "footer",
] as const;
export type PatternCategory = (typeof PATTERN_CATEGORIES)[number];

export interface PatternContext {
  dna: VisualDNA;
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
