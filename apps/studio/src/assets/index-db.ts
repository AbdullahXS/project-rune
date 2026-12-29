/**
 * What was worked out about files and projects, so that thousands can be listed without opening
 * them: small pictures, colours, and what each project holds. All of it can be made again, so it
 * is kept apart from the projects and may be lost.
 */
import type { VectorAsset } from "@rune/document";
import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import type { ProjectIndex } from "./catalogue.ts";
import type { Thumb } from "./thumbs.ts";

interface IndexDB extends DBSchema {
  thumbs: { key: string; value: Thumb };
  projects: { key: string; value: ProjectIndex };
  drawings: { key: string; value: VectorAsset };
}

let opening: Promise<IDBPDatabase<IndexDB> | null> | null = null;
const open = () => {
  opening ??= openDB<IndexDB>("rune-index", 1, {
    upgrade(db) {
      for (const name of ["thumbs", "projects", "drawings"] as const) db.createObjectStore(name);
    },
    blocking() {
      void opening?.then((db) => db?.close());
      opening = null;
    },
    terminated() {
      opening = null;
    },
  }).catch(() => {
    // Private windows may refuse: everything is then worked out anew.
    opening = null;
    return null;
  });
  return opening;
};

type Name = "thumbs" | "projects" | "drawings";

export async function recall<N extends Name>(
  name: N,
  key: string,
): Promise<IndexDB[N]["value"] | undefined> {
  try {
    return (await (await open())?.get(name, key)) as IndexDB[N]["value"] | undefined;
  } catch {
    return undefined;
  }
}

export async function remember<N extends Name>(
  name: N,
  key: string,
  value: IndexDB[N]["value"],
): Promise<void> {
  try {
    await (await open())?.put(name, value as never, key);
  } catch {
    // Full or refused: only costs the work again.
  }
}

export async function recallAll<N extends Name>(
  name: N,
): Promise<Map<string, IndexDB[N]["value"]>> {
  try {
    const db = await open();
    if (!db) return new Map();
    const tx = db.transaction(name);
    const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()]);
    return new Map(keys.map((key, i) => [key as string, values[i] as IndexDB[N]["value"]]));
  } catch {
    return new Map();
  }
}

/** What the pictures look like, without the pictures themselves. */
export async function recallLooks(): Promise<Map<string, Pick<Thumb, "colours" | "hash">>> {
  const out = new Map<string, Pick<Thumb, "colours" | "hash">>();
  try {
    const db = await open();
    let at = await db?.transaction("thumbs").store.openCursor();
    while (at) {
      const { colours, hash } = at.value;
      out.set(at.key, { ...(colours && { colours }), ...(hash && { hash }) });
      at = await at.continue();
    }
  } catch {
    // Then they are read again.
  }
  return out;
}

/** Drops what belongs to files or projects that are gone. */
export async function forgetOthers(name: Name, keep: ReadonlySet<string>): Promise<void> {
  try {
    const db = await open();
    if (!db) return;
    const tx = db.transaction(name, "readwrite");
    for (const key of await tx.store.getAllKeys()) {
      if (!keep.has(key as string)) void tx.store.delete(key);
    }
    await tx.done;
  } catch {
    // Next time.
  }
}
