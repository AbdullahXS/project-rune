/** A short stand-in for a document in a job key: the same object is the same input. */
import type { RuneDocument } from "@rune/document";

const seen = new WeakMap<RuneDocument, number>();
let last = 0;

export function docKey(doc: RuneDocument): number {
  let key = seen.get(doc);
  if (key === undefined) {
    key = ++last;
    seen.set(doc, key);
  }
  return key;
}

export const versionKey = (doc: RuneDocument, pageId: string, seed: number) =>
  `versions:${docKey(doc)}:${pageId}:${seed}`;
