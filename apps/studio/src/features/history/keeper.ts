/** When versions are made without being asked, and which of them are kept. */
import type { RuneDocument } from "@rune/document";
import type { VersionInfo, VersionStore } from "../../platform/types.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** While someone works, one version for every ten minutes. */
export const EVERY = 10 * MINUTE;
const MOST = 100;

/**
 * The automatic versions to let go: all of the last day stay, then the last of each day for a month,
 * then the last of each week. Named versions and those made before a restore are never on the list.
 */
export function outgrown(versions: readonly VersionInfo[], now: number): string[] {
  const seen = new Set<string>();
  const drop: string[] = [];
  let kept = 0;
  // Newest first, so the first of a day is its last version.
  const auto = versions
    .filter((v) => v.reason === "auto" && !v.label)
    .toSorted((a, b) => (a.at < b.at ? 1 : -1));
  for (const version of auto) {
    const at = Date.parse(version.at);
    const age = now - at;
    const slot =
      age < DAY
        ? version.id
        : age < 30 * DAY
          ? `d${Math.floor(at / DAY)}`
          : `w${Math.floor(at / (7 * DAY))}`;
    if (seen.has(slot) || kept >= MOST) drop.push(version.id);
    else {
      seen.add(slot);
      kept++;
    }
  }
  return drop;
}

export interface Keeper {
  /** The project was opened: keep it as it is before anything changes. */
  opened(doc: RuneDocument): Promise<void>;
  /** The project was saved. */
  saved(doc: RuneDocument): Promise<void>;
}

const content = (doc: RuneDocument) =>
  JSON.stringify({ ...doc, meta: { ...doc.meta, updatedAt: "" } });

export function createKeeper(store: VersionStore, now: () => number = Date.now): Keeper {
  let last = Number.NEGATIVE_INFINITY;
  let busy = false;
  const keep = async (doc: RuneDocument) => {
    const at = now();
    await store.add(doc, { reason: "auto", at: new Date(at).toISOString() });
    last = at;
    const drop = outgrown(await store.list(doc.id), at);
    if (drop.length) await store.remove(doc.id, drop);
  };
  return {
    async opened(doc) {
      const [newest] = await store.list(doc.id);
      const before = newest && (await store.get(doc.id, newest.id).catch(() => undefined));
      if (before && content(before as RuneDocument) === content(doc)) last = now();
      else await keep(doc);
    },
    async saved(doc) {
      if (busy || now() - last < EVERY) return;
      busy = true;
      try {
        await keep(doc);
      } finally {
        busy = false;
      }
    },
  };
}
