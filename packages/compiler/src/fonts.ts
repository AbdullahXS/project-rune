import type { VisualDNA } from "@rune/document";

/** One Google Fonts CSS2 URL covering every `source: "google"` font, or null when none. */
export function googleFontsHref(dna: VisualDNA): string | null {
  const families = new Map<string, Set<number>>();
  for (const font of Object.values(dna.font)) {
    if (font.source !== "google") continue;
    const weights = families.get(font.family) ?? new Set<number>();
    for (const w of font.weights) weights.add(w);
    families.set(font.family, weights);
  }
  if (families.size === 0) return null;
  const parts = [...families.keys()].sort().map((family) => {
    const weights = [...(families.get(family) as Set<number>)].sort((a, b) => a - b);
    return `family=${family.replaceAll(" ", "+")}:wght@${weights.join(";")}`;
  });
  return `https://fonts.googleapis.com/css2?${parts.join("&")}&display=swap`;
}
