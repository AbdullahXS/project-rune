/** Names of records, the same on every platform. */

/** `my-assets`, `sha256`. The two are joined by the first `_`, which a collection cannot have. */
export function recordKey(collection: string, key: string): string {
  if (!/^[a-z][a-z0-9-]{0,29}$/.test(collection)) throw new Error(`Bad collection: ${collection}`);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) throw new Error(`Bad key: ${key}`);
  return `${collection}_${key}`;
}

/** Undefined would leave a key without a value, which reads as damage. */
export function assertValue(value: unknown): void {
  if (value === undefined) throw new Error("A record needs a value");
}

/** The names of the collections these stored keys belong to. */
export const collectionsOf = (stored: readonly string[]): string[] => [
  ...new Set(stored.map((key) => key.slice(0, key.indexOf("_")))),
];

/** The key within its collection, or null for a record of another one. */
export const keyIn = (collection: string, stored: string): string | null =>
  stored.startsWith(`${collection}_`) ? stored.slice(collection.length + 1) : null;
