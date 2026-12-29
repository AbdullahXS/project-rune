import { CONVERSION_PATTERNS } from "./patterns/conversion.ts";
import { FEATURE_PATTERNS } from "./patterns/features.ts";
import { FOOTER_PATTERNS } from "./patterns/footer.ts";
import { HERO_PATTERNS } from "./patterns/hero.ts";
import { MORE_PATTERNS } from "./patterns/more.ts";
import { NAVIGATION_PATTERNS } from "./patterns/navigation.ts";
import { PHOTO_PATTERNS } from "./patterns/photo.ts";
import { SOCIAL_PROOF_PATTERNS } from "./patterns/social-proof.ts";
import { PATTERN_CATEGORIES, type PatternCategory, type PatternDefinition } from "./types.ts";

export { createKit, type Kit } from "./kit.ts";
export { createAssetSink } from "./patterns/assets.ts";
export * from "./templates.ts";
export * from "./types.ts";

/** Page order: header first, footer last. */
export const PATTERNS: readonly PatternDefinition[] = Object.freeze(
  [
    ...NAVIGATION_PATTERNS,
    ...HERO_PATTERNS,
    ...SOCIAL_PROOF_PATTERNS,
    ...FEATURE_PATTERNS,
    ...CONVERSION_PATTERNS,
    ...FOOTER_PATTERNS,
    ...MORE_PATTERNS,
    ...PHOTO_PATTERNS,
  ].sort((a, b) => PATTERN_CATEGORIES.indexOf(a.category) - PATTERN_CATEGORIES.indexOf(b.category)),
);

export function getPattern(id: string): PatternDefinition | undefined {
  return PATTERNS.find((p) => p.id === id);
}

export function patternsByCategory(): Record<PatternCategory, PatternDefinition[]> {
  const out = Object.fromEntries(
    PATTERN_CATEGORIES.map((c) => [c, [] as PatternDefinition[]]),
  ) as Record<PatternCategory, PatternDefinition[]>;
  for (const pattern of PATTERNS) out[pattern.category].push(pattern);
  return out;
}
