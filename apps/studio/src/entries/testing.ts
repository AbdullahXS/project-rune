/** For tests: adds to one entry file, as its track would, and takes it away again. */
import { ENTRIES } from "./index.ts";
import type { TrackEntry } from "./types.ts";

export function addEntry(track: keyof typeof ENTRIES, added: TrackEntry): () => void {
  const entry: TrackEntry = ENTRIES[track];
  const before = { ...entry };
  Object.assign(entry, added);
  return () => {
    for (const key of Object.keys(entry)) delete entry[key as keyof TrackEntry];
    Object.assign(entry, before);
  };
}
