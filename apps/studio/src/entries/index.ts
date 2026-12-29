/** All entry files together. Shared places ask here, each time anew. */
import { assets } from "./assets.ts";
import { business } from "./business.ts";
import { devices } from "./devices.ts";
import { film } from "./film.ts";
import { imports } from "./import.ts";
import { material } from "./material.ts";
import { output } from "./output.ts";
import { studio } from "./studio.ts";
import type { TrackEntry } from "./types.ts";

export const ENTRIES = {
  assets,
  material,
  output,
  import: imports,
  studio,
  film,
  business,
  devices,
};

type Item<K extends keyof TrackEntry> = NonNullable<TrackEntry[K]>[number];

/** Everything the tracks added of one kind. */
export const entriesOf = <K extends keyof TrackEntry>(kind: K): Item<K>[] =>
  Object.values(ENTRIES as Record<string, TrackEntry>).flatMap(
    (entry) => (entry[kind] ?? []) as Item<K>[],
  );

/** One that fails does not keep the others from running. */
export function beginEntries(report: (error: unknown, what: string) => void): void {
  for (const begin of entriesOf("begin")) {
    void (async () => begin())().catch((error) => report(error, "start"));
  }
}
