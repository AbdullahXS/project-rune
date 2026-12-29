/**
 * Lists of a person's own things (presets, brushes, …) in the device store. Read once, then kept
 * in memory, so that a screen can draw without waiting; every change is written at once.
 *
 * What `localStorage` still holds under the old name is brought over on the first reading. It
 * goes away there only when everything of it is stored.
 */
import { useEffect, useSyncExternalStore } from "react";
import { getPlatform, type PlatformAdapter } from "../platform/index.ts";

export interface OwnItem<T> {
  id: string;
  value: T;
}

export interface OwnList<T> {
  /** What is known now: empty until the first reading is done. */
  all(): readonly OwnItem<T>[];
  /** Reads the store; the second call only waits for the first. */
  load(): Promise<readonly OwnItem<T>[]>;
  /** A new one without `id`. Throws when it cannot be stored; the list then stays as it was. */
  put(value: T, id?: string): Promise<string>;
  remove(id: string): Promise<void>;
  /** After something else wrote to the store, such as an opened file. */
  again(): Promise<void>;
  subscribe(changed: () => void): () => void;
}

const lists = new Set<OwnList<unknown>>();
/** All lists read their store again. */
export const refreshOwn = () => Promise.all([...lists].map((list) => list.again()));

export function createOwnList<T>(options: {
  /** Name in `platform.records`. */
  collection: string;
  /** Null for what cannot be used. It stays in the store, but is not shown. */
  parse: (raw: unknown) => T | null;
  /** The old name in `localStorage`, a JSON list. */
  old?: string;
  platform?: () => Pick<PlatformAdapter, "records">;
}): OwnList<T> {
  const { collection, parse, old, platform = getPlatform } = options;
  const listeners = new Set<() => void>();
  let items: readonly OwnItem<T>[] = [];
  let reading: Promise<readonly OwnItem<T>[]> | undefined;
  const show = (next: readonly OwnItem<T>[]) => {
    items = next;
    for (const changed of listeners) changed();
  };

  async function bringOver() {
    if (!old) return;
    let raw: unknown;
    try {
      raw = JSON.parse(localStorage.getItem(old) ?? "null");
    } catch {
      return;
    }
    if (!Array.isArray(raw)) return;
    let n = 0;
    for (const value of raw) {
      // The same keys each time: a move that was cut short does not store anything twice.
      const key = `old-${String(n++).padStart(4, "0")}`;
      if (value !== null && value !== undefined)
        await platform().records.put(collection, key, value);
    }
    localStorage.removeItem(old);
  }
  async function read() {
    await bringOver();
    const all = await platform().records.list(collection);
    show(
      all.flatMap(({ key, value }) => {
        const parsed = parse(value);
        return parsed === null ? [] : [{ id: key, value: parsed }];
      }),
    );
    return items;
  }

  const list: OwnList<T> = {
    all: () => items,
    load() {
      reading ??= read().catch((error) => {
        // Tried again by the next one who asks.
        reading = undefined;
        throw error;
      });
      return reading;
    },
    async put(value, id) {
      await list.load();
      const key = id ?? crypto.randomUUID();
      await platform().records.put(collection, key, value);
      const known = items.some((i) => i.id === key);
      show(
        known
          ? items.map((i) => (i.id === key ? { id: key, value } : i))
          : [...items, { id: key, value }],
      );
      return key;
    },
    async remove(id) {
      await list.load();
      await platform().records.remove(collection, id);
      show(items.filter((i) => i.id !== id));
    },
    async again() {
      if (!reading) return;
      reading = undefined;
      await list.load();
    },
    subscribe(changed) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
  lists.add(list as OwnList<unknown>);
  return list;
}

/** The list in a component; asks for it the first time. */
export function useOwnList<T>(list: OwnList<T>, onError?: (error: unknown) => void) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once for each list
  useEffect(() => {
    list.load().catch((error) => onError?.(error));
  }, [list]);
  return useSyncExternalStore(list.subscribe, list.all);
}
