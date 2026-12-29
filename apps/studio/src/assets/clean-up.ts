/**
 * Clean-up of this device. It proposes only files that a project holds without using them and that
 * nothing else needs: no other project, no backup, kit, template or record, not My assets and not the
 * clipboard. An earlier version needs all it lists when somebody named it or it was made before a
 * restore; an automatic one needs what it shows, and is itself never changed. If anything that could name a file cannot be read, or an editor
 * is open in any window, nothing is proposed and nothing is removed.
 */
import { type Asset, assetFiles, commit, loadDocument, type RuneDocument } from "@rune/document";
import type { PlatformAdapter, VersionInfo } from "../platform/types.ts";
import { referencedHashes } from "../platform/web-blobs.ts";
import { whileNotOpen } from "../sync/editor-lock.ts";
import { listedOnly } from "./old-versions.ts";
import { removeOps, unusedAssets } from "./used.ts";

/** Whose files they are, in words. A collection that is not here is read all the same. */
const RECORDS: Record<string, string> = {
  "my-assets": "My assets",
  templates: "a template",
  "shared-parts": "a shared part",
  "own-brushes": "a brush of your own",
  "own-presets": "a preset of your own",
};

export interface Damaged {
  kind: "project" | "backup" | "history" | "kit" | "record";
  /** Of the project where there is one, else the key. */
  id: string;
  name: string;
  /** Not broken, but made with a newer version of Rune: nothing may take its place. */
  newer?: true;
}

export interface Removable {
  asset: Asset;
  /** Its files that nothing else needs. */
  files: { sha256: string; bytes: number }[];
  /** An automatic version lists one of them, and loses it too. */
  inVersions: boolean;
}

export interface ProjectCleanUp {
  id: string;
  name: string;
  removable: Removable[];
  /** Unused here as well, but its file is needed elsewhere. */
  kept: { asset: Asset; why: string }[];
}

export interface CleanUp {
  damaged: Damaged[];
  /** A project is open in this or another window. */
  open: boolean;
  projects: ProjectCleanUp[];
  /** By version: the offered files that it lists without using them. */
  onlyListed: ReadonlyMap<string, ReadonlySet<string>>;
}

type Store = Pick<
  PlatformAdapter,
  "projects" | "backups" | "versions" | "kits" | "records" | "blobs"
>;

/** What this browser holds beside the stored projects: the clipboard and changes put aside. */
export function namedOnDevice(): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? "";
      const aside = key.startsWith("rune.leftover.");
      if (key !== "rune.clipboard" && !aside) continue;
      const found = new Set<string>();
      referencedHashes(localStorage.getItem(key), found);
      for (const sha of found) out.set(sha, aside ? "changes not saved yet" : "the clipboard");
    }
  } catch {
    // No such storage: nothing is held there.
  }
  return out;
}

/** An editor holds one of these locks in every tab, see `holdForEditor` and `holdOpen`. */
async function editorOpen(): Promise<boolean> {
  const { held = [] } = (await globalThis.navigator?.locks?.query?.()) ?? {};
  return held.some((l) => /^rune-(editor|open):/.test(l.name ?? ""));
}

const hashes = (value: unknown): Set<string> => {
  const out = new Set<string>();
  referencedHashes(value, out);
  return out;
};

const newer = (loaded: ReturnType<typeof loadDocument>): Pick<Damaged, "newer"> =>
  !loaded.ok && loaded.reason === "too-new" ? { newer: true } : {};

/** The hashes a design needs without its unused assets, and the files of those. */
function split(doc: RuneDocument) {
  const gone = new Set(unusedAssets(doc));
  const assets = Object.fromEntries(Object.entries(doc.assets).filter(([id]) => !gone.has(id)));
  return {
    unused: [...gone].map((id) => doc.assets[id] as Asset),
    named: hashes({ ...doc, assets }),
  };
}

export async function planCleanUp(
  store: Store,
  device: ReadonlyMap<string, string> = namedOnDevice(),
): Promise<CleanUp> {
  const damaged: Damaged[] = [];
  /** Hash to who needs it, in words. The first is said. */
  const named = new Map<string, string>(device);
  const name = (all: Iterable<string>, who: string) => {
    for (const sha of all) if (!named.has(sha)) named.set(sha, who);
  };
  const found: { id: string; name: string; unused: Asset[]; versions: VersionInfo[] }[] = [];
  /** A damaged disk or database answers with an error, which is not "nothing". */
  const BROKEN = Symbol("broken");
  const ask = <T>(read: Promise<T>): Promise<T | typeof BROKEN> => read.catch(() => BROKEN);

  for (const summary of await store.projects.list()) {
    const { id, name: title } = summary;
    // One project at a time, so that they are never all in memory.
    const loaded = loadDocument(await ask(store.projects.get(id)));
    const versions: VersionInfo[] = [];
    if (loaded.ok) {
      const { unused, named: used } = split(loaded.doc);
      name(used, title);
      found.push({ id, name: title, unused, versions });
    } else damaged.push({ kind: "project", id, name: title, ...newer(loaded) });

    const stored = await ask(store.backups.get(id));
    if (stored !== undefined) {
      const backup = loadDocument(stored);
      // What it holds unused goes with the project's own; what it uses, somebody may want back.
      if (backup.ok) name(split(backup.doc).named, `the last good copy of ${title}`);
      else damaged.push({ kind: "backup", id, name: title, ...newer(backup) });
    }
    const list: unknown = await ask(store.versions.list(id));
    if (Array.isArray(list) && list.every((v) => Array.isArray(v?.files))) {
      versions.push(...(list as VersionInfo[]));
    } else damaged.push({ kind: "history", id, name: title });
  }
  for (const kit of await store.kits.list()) name(hashes(kit), `the kit ${kit.name}`);
  for (const collection of await store.records.collections()) {
    const who = RECORDS[collection] ?? "something of your own";
    for (const { key, value } of await store.records.list(collection)) {
      if (typeof value === "object" && value !== null) name(hashes(value), who);
      else damaged.push({ kind: "record", id: key, name: who });
    }
  }
  const open = await editorOpen();
  if (damaged.length > 0 || open) return { damaged, open, projects: [], onlyListed: new Map() };

  // Versions last, and only those that matter: each has to be unpacked to see what it shows.
  const free = new Set(
    found.flatMap((p) => p.unused.flatMap((a) => assetFiles(a).map((f) => f.sha256))),
  );
  const listed = new Map<string, Set<string>>();
  for (const { id, name: title, versions } of found) {
    for (const version of versions) {
      const asked = version.files.filter((sha) => free.has(sha) && !named.has(sha));
      if (asked.length === 0) continue;
      const only = await listedOnly(store.versions, id, version);
      name(
        asked.filter((sha) => !only.has(sha)),
        `an earlier version of ${title}`,
      );
      const spared = asked.filter((sha) => only.has(sha));
      if (spared.length > 0) listed.set(version.id, new Set(spared));
    }
  }
  const inVersions = new Set([...listed.values()].flatMap((files) => [...files]));

  const projects = found.flatMap(({ id, name: title, unused }): ProjectCleanUp[] => {
    const removable: Removable[] = [];
    const kept: ProjectCleanUp["kept"] = [];
    for (const asset of unused) {
      const files = assetFiles(asset);
      // Drawings are part of the project itself and take next to nothing.
      if (files.length === 0) continue;
      const free = files.filter((f) => !named.has(f.sha256));
      if (free.length === files.length) {
        removable.push({
          asset,
          files: free.map(({ sha256, bytes }) => ({ sha256, bytes })),
          inVersions: free.some((f) => inVersions.has(f.sha256)),
        });
      } else {
        const why = files.map((f) => named.get(f.sha256)).find(Boolean) as string;
        kept.push({ asset, why });
      }
    }
    return removable.length + kept.length > 0 ? [{ id, name: title, removable, kept }] : [];
  });
  return { damaged, open, projects, onlyListed: listed };
}

/** `project asset`, for a choice. */
export const choiceKey = (projectId: string, assetId: string) => `${projectId} ${assetId}`;

/** Bytes that come free. A file two projects hold unused goes only when both let go of it. */
export function freed(plan: CleanUp, chosen: ReadonlySet<string>): number {
  const files = new Map<string, number>();
  const stays = new Set<string>();
  for (const { id, removable } of plan.projects) {
    for (const { asset, files: own } of removable) {
      for (const f of own) {
        if (chosen.has(choiceKey(id, asset.id))) files.set(f.sha256, f.bytes);
        else stays.add(f.sha256);
      }
    }
  }
  return [...files].reduce((sum, [sha, bytes]) => (stays.has(sha) ? sum : sum + bytes), 0);
}

export type CleanUpResult =
  | { ok: true; assets: number; files: number; bytes: number; skipped: string[] }
  | { ok: false; reason: "damaged" | "open"; damaged: Damaged[] };

/**
 * Removes what was chosen, after asking everything again: a design may have changed since the list
 * was shown. Only what is still proposed goes.
 */
export async function runCleanUp(
  store: Store,
  chosen: ReadonlySet<string>,
  device?: ReadonlyMap<string, string>,
): Promise<CleanUpResult> {
  const plan = await planCleanUp(store, device);
  if (plan.damaged.length > 0) return { ok: false, reason: "damaged", damaged: plan.damaged };
  if (plan.open) return { ok: false, reason: "open", damaged: [] };

  const done = new Set<string>();
  const skipped: string[] = [];
  for (const project of plan.projects) {
    const ids = project.removable.flatMap(({ asset }) =>
      chosen.has(choiceKey(project.id, asset.id)) ? [asset.id] : [],
    );
    if (ids.length === 0) continue;
    const written = await whileNotOpen(async () => {
      const before = await store.projects.getSummary(project.id);
      const loaded = loadDocument(await store.projects.get(project.id));
      if (!loaded.ok) throw new Error("not readable");
      const free = new Set(unusedAssets(loaded.doc));
      const result = commit(
        loaded.doc,
        removeOps(
          loaded.doc,
          ids.filter((id) => free.has(id)),
        ),
        {
          actor: "user",
        },
      );
      if (!result.ok) throw new Error(result.error.message);
      const put = await store.projects.put(result.doc, {
        when: (now) => now?.updatedAt === before?.updatedAt && now?.copy === before?.copy,
      });
      if (!put) throw new Error("changed meanwhile");
      await lighten(store, project.id, ids);
      for (const id of ids) if (free.has(id)) done.add(choiceKey(project.id, id));
    }, project.id).catch(() => false);
    if (!written) skipped.push(project.name);
  }
  // Versions let go only of what was removed just now, not of all that could have been.
  const gone = new Set(
    plan.projects.flatMap((p) =>
      p.removable.flatMap(({ asset, files }) =>
        done.has(choiceKey(p.id, asset.id)) ? files.map((f) => f.sha256) : [],
      ),
    ),
  );
  const onlyListed = new Map(
    [...plan.onlyListed].map(([id, files]) => [
      id,
      new Set([...files].filter((sha) => gone.has(sha))),
    ]),
  );
  // Decides once more by itself which files nothing names, over everything that is stored.
  const names = (device ?? namedOnDevice()).keys();
  const { removed, unreadable } = await store.blobs.collectGarbage(names, onlyListed);
  return {
    ok: true,
    assets: done.size,
    files: removed,
    // Nothing went when something could not be read after all, or an editor was opened meanwhile.
    bytes: unreadable.length === 0 && removed > 0 ? freed(plan, done) : 0,
    skipped,
  };
}

/** The last good copy lets go of the same unused assets; it stays a good copy. */
async function lighten(store: Store, id: string, ids: readonly string[]): Promise<void> {
  const loaded = loadDocument(await store.backups.get(id));
  if (!loaded.ok) return;
  const free = new Set(unusedAssets(loaded.doc));
  const ops = removeOps(
    loaded.doc,
    ids.filter((x) => free.has(x)),
  );
  const result = commit(loaded.doc, ops, { actor: "user" });
  if (ops.length > 0 && result.ok) await store.backups.put(result.doc);
}
