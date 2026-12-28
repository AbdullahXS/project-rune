import type { RuneDocument } from "@rune/document";
import { resolveColor } from "@rune/motion";

/** White, or black on a light background, so a new layer can be seen. */
export function ink(doc: RuneDocument, background: unknown): string {
  const [r, g, b, a] = resolveColor(doc, background);
  return a > 0.5 && 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#000000" : "#ffffff";
}
