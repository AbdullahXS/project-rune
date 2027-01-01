import type { RuneDocument } from "@rune/document";
import { withRetry } from "@rune/engine/errors";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { dropLeftover, fitsOver, readLeftover } from "../store/leftover.ts";

/** In the history, for changes that another version took the place of. With a name it stays there. */
export const NOT_IN_DESIGN = "Your changes, not in the design";

/**
 * The document with the changes that were not stored when the page last closed. When it was changed
 * elsewhere since, that newer one opens and the older changes go to the history: `replaced`.
 */
export async function withLeftover(
  doc: RuneDocument,
  replaced?: () => void,
): Promise<RuneDocument> {
  const left = readLeftover(doc.id);
  if (!left) return doc;
  const platform = getPlatform();
  try {
    const newer = await withRetry(() =>
      platform.projects.put(left.doc, { when: (stored) => fitsOver(left, stored) }),
    );
    if (!newer && JSON.stringify(left.doc) !== JSON.stringify(doc)) {
      await platform.versions.add(left.doc, { reason: "auto", label: NOT_IN_DESIGN, at: left.at });
      replaced?.();
    }
    dropLeftover(doc.id);
    return newer ? left.doc : doc;
  } catch (error) {
    // It stays aside for the next time.
    reportError(error, "unsaved changes");
    return doc;
  }
}
