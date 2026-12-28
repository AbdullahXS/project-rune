/** The packs on offer and those installed. One for the whole window, so a download outlives the panel. */
import { useSyncExternalStore } from "react";
import { createInstaller, type InstallState } from "../../downloads/installer.ts";
import { createDownloadStore } from "../../downloads/store.ts";
import { reportError } from "../../engine/errors.ts";
import type { StockKind } from "../kinds.ts";
import { createSearch } from "../search.ts";
import { type OpenPack, openPack, verifyPack } from "./archive.ts";
import { type CatalogueEntry, loadCatalogue } from "./catalogue.ts";
import type { PackItem, PackKind, PackManifest } from "./manifest.ts";

export interface InstalledPack extends OpenPack {
  sha256: string;
  bytes: number;
}
export interface Found {
  pack: InstalledPack;
  item: PackItem;
}

const KINDS: Partial<Record<StockKind, readonly PackKind[]>> = {
  pictures: ["picture"],
  illustrations: ["illustration"],
  textures: ["texture"],
  sounds: ["sound"],
  scene: ["model", "light"],
  fonts: ["font"],
};

export interface Library {
  /** False until the list and the installed packs have been read. */
  known: boolean;
  offered: readonly CatalogueEntry[];
  installed: readonly InstalledPack[];
  states: ReadonlyMap<string, InstallState>;
}

const store = createDownloadStore("packs");
/** A page cannot download packs itself; there the person chooses the downloaded file. */
export const canDownload = store.fetch !== undefined;

const installer = createInstaller(store, async (file, options) =>
  verifyPack(await openPack(file), options),
);

let library: Library = { known: false, offered: [], installed: [], states: installer.states() };
const listeners = new Set<() => void>();
const publish = (change: Partial<Library>) => {
  library = { ...library, ...change };
  for (const listener of listeners) listener();
};
installer.subscribe(() => publish({ states: installer.states() }));

async function readInstalled(): Promise<void> {
  const ready = [...installer.states()].filter(([, s]) => s.at === "ready").map(([key]) => key);
  const installed: InstalledPack[] = [];
  for (const sha256 of ready) {
    const known = library.installed.find((p) => p.sha256 === sha256);
    try {
      const file = known ? null : await installer.open(sha256);
      if (known) installed.push(known);
      else if (file) installed.push({ ...(await openPack(file)), sha256, bytes: file.size });
    } catch (error) {
      reportError(error, "content pack");
    }
  }
  installed.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "en"));
  publish({ installed });
}

let reading: Promise<void> | undefined;
/** Reads the list and what is installed, once. */
export function readLibrary(): Promise<void> {
  reading ??= (async () => {
    const [offered] = await Promise.all([
      loadCatalogue().catch((error) => {
        reportError(error, "list of packs");
        return [];
      }),
      installer.refresh().catch((error) => reportError(error, "content packs")),
    ]);
    await readInstalled();
    publish({ offered, known: true });
  })();
  return reading;
}

/** Adds a pack, or goes on with it. An older version makes way once the new one is complete. */
export async function addPack(entry: CatalogueEntry, chosen?: Blob): Promise<void> {
  if (!(await installer.add(entry, chosen))) return;
  const older = library.installed.filter(
    (p) => p.manifest.id === entry.id && p.sha256 !== entry.sha256,
  );
  for (const pack of older) await installer.remove(pack.sha256);
  await readInstalled();
}
export const pausePack = (sha256: string) => installer.pause(sha256);
export async function removePack(sha256: string): Promise<void> {
  await installer.remove(sha256);
  await readInstalled();
}

export const useLibrary = (): Library =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => library,
  );

export const kindsOf = (manifest: PackManifest) => new Set(manifest.items.map((i) => i.kind));

/** What installed packs hold for one shelf. */
export const itemsFor = (kind: StockKind, installed: readonly InstalledPack[]): Found[] =>
  installed.flatMap((pack) =>
    pack.manifest.items
      .filter((item) => KINDS[kind]?.includes(item.kind))
      .map((item) => ({ pack, item })),
  );

export const searchItems = (found: readonly Found[]) =>
  createSearch(found, ({ item, pack }) => ({
    name: item.name,
    more: [...item.tags, item.kind, item.author, pack.manifest.name].join(" "),
  }));
