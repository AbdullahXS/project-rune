/**
 * Stores what an open editor holds. Another tab of the same person can have the project open too:
 * what that one stored since is put together with it, as other people's changes are (ADR-0036).
 */
import {
  createId,
  loadDocument,
  mergeDocuments,
  type Role,
  type RuneDocument,
  sameValue,
} from "@rune/document";
import type { PlatformAdapter, ProjectSummary } from "../platform/types.ts";

type Projects = Pick<PlatformAdapter["projects"], "get" | "getSummary" | "put">;

export function createSaver(
  projects: Projects,
  opened: RuneDocument,
  /** Read before the project itself. */
  summary: ProjectSummary | undefined,
  role: () => Role | undefined = () => undefined,
) {
  const { id } = opened;
  const by = createId("e");
  let seen = summary;
  /** What the editor had when it last stored, and what is stored: more, when a tab added to it. */
  let shown = opened;
  let shownCopy = summary?.copy;
  let stored = opened;

  /** Nobody else has written since. */
  const when = (now: ProjectSummary | undefined) =>
    !now ||
    now.by === by ||
    (now.by === seen?.by && now.copy === seen?.copy && now.updatedAt === seen?.updatedAt);
  const put = (doc: RuneDocument) => projects.put(doc, { when, by });
  const look = async (): Promise<boolean> => {
    const now = await projects.getSummary(id);
    const loaded = loadDocument(await projects.get(id));
    if (!loaded.ok) return false;
    seen = now;
    stored = loaded.doc;
    return true;
  };
  const together = (mine: RuneDocument): RuneDocument | null => {
    if (shown === stored) return mine;
    const merged = mergeDocuments(shown, stored, mine, { role: role() });
    if (!merged.ok) return null;
    // The cloud's version came in there. What it says otherwise than this one stands.
    const cloud = seen?.copy !== shownCopy;
    return cloud && merged.clashes.some((c) => c.kind === "mine") ? null : merged.doc;
  };

  return {
    /** For whoever else writes for this editor: never over what it does not show yet. */
    by,
    when: (now: ProjectSummary | undefined) => shown === stored && when(now),
    /** For work put aside when the page closes: over which stored project it may go. */
    known: () => ({
      ...(seen?.copy && { copy: seen.copy }),
      by: shown === stored ? by : "",
      ...(shown === stored && seen?.updatedAt && { seenAt: seen.updatedAt }),
    }),
    /** The other tab stored something that this editor does not show yet. */
    behind: () => shown !== stored,
    /** False when the two do not fit together: then nothing was written. */
    async save(doc: RuneDocument): Promise<boolean> {
      for (;;) {
        const next = together(doc);
        if (!next) return false;
        if (await put(next)) {
          shown = doc;
          stored = next;
          return true;
        }
        if (!(await look())) return false;
      }
    },
    /** For `takeIn` of the editor: brings in what the other tab stored. */
    together,
    async keep(doc: RuneDocument): Promise<boolean> {
      if (!sameValue(doc, stored) && !(await put(doc))) return false;
      shown = doc;
      stored = doc;
      shownCopy = seen?.copy;
      return true;
    },
    /** The editor shows `doc` now, and it was stored in its name. */
    took(doc: RuneDocument, now: ProjectSummary | undefined) {
      shown = doc;
      stored = doc;
      seen = now;
      shownCopy = now?.copy;
    },
  };
}
