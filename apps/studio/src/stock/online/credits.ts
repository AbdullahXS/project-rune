import type { RuneDocument } from "@rune/document";

/** The credits of everything in the project that has any, one line each. */
export function creditsText(doc: RuneDocument): string {
  const lines = Object.values(doc.assets).flatMap((asset) => {
    const credit = "credit" in asset ? asset.credit : undefined;
    if (!credit) return [];
    const about = [
      credit.author && `by ${credit.author}`,
      credit.license,
      credit.sourceUrl,
      credit.retrieved && `retrieved ${credit.retrieved}`,
    ].filter(Boolean);
    if (!about.length) return [];
    // A name with a line break must not become a second credit.
    return [`${asset.name}: ${about.join(", ")}`.replace(/\s+/g, " ")];
  });
  return [...new Set(lines)].sort((a, b) => a.localeCompare(b, "en")).join("\n");
}
