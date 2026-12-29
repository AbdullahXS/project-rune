/** Every file of all projects on this device, once, with the projects that use it. */
import type { Asset, RuneDocument, VectorAsset } from "@rune/document";
import { fits } from "../editor/assets/panel-list.ts";
import { canonical, identityOf } from "./identity.ts";
import { bytesOf, type Shelf, shelfOf } from "./kinds.ts";
import type { Own, PlainFile } from "./mine.ts";
import { countUses, isCopy, masksOf, usedAssets } from "./used.ts";

/** What a project holds, kept so that it is opened again only after it has changed. */
export interface ProjectIndex {
  v: 1;
  /** Of the stored project; another one means that it has to be read again. */
  stamp: string;
  name: string;
  /** Of its design system, for its drawings. */
  colours: Record<string, string>;
  entries: IndexEntry[];
}

export interface IndexEntry {
  key: string;
  asset: Asset;
  uses: number;
  /** A large drawing is kept by itself and read when it is seen. */
  apart?: true;
}

const LARGE_DRAWING = 20_000;

export async function indexOf(
  doc: RuneDocument,
  stamp: string,
): Promise<{ index: ProjectIndex; drawings: Map<string, VectorAsset> }> {
  const counts = countUses(doc);
  const used = usedAssets(doc);
  const masks = masksOf(doc.assets);
  const drawings = new Map<string, VectorAsset>();
  const entries: IndexEntry[] = [];
  for (const asset of Object.values(doc.assets)) {
    if (masks.has(asset.id) || isCopy(asset, doc.assets)) continue;
    const key = await identityOf(asset);
    const uses = counts.get(asset.id) ?? (used.has(asset.id) ? 1 : 0);
    if (asset.kind === "vector" && canonical(asset).length > LARGE_DRAWING) {
      drawings.set(key, asset);
      const { drafting: _d, chart: _c, recipe: _r, ...light } = asset;
      entries.push({ key, asset: { ...light, nodes: {}, rootIds: [] }, uses, apart: true });
    } else entries.push({ key, asset, uses });
  }
  const colours = Object.fromEntries(
    Object.entries(doc.dna.color).map(([name, c]) => [name, c.value]),
  );
  return { index: { v: 1, stamp, name: doc.meta.name, colours, entries }, drawings };
}

export interface InProject {
  id: string;
  name: string;
  assetId: string;
  uses: number;
}

export interface Entry {
  key: string;
  name: string;
  shelf: Shelf;
  bytes: number;
  /** One of them; they show the same. Documents have none. */
  asset?: Asset;
  file?: PlainFile;
  apart?: boolean;
  colours?: Record<string, string>;
  projects: InProject[];
  tags: string[];
  favourite: boolean;
  collections: string[];
  /** It has a record of its own. */
  own: boolean;
  addedAt: string;
}

export function merge(
  projects: ReadonlyMap<string, ProjectIndex>,
  own: ReadonlyMap<string, Own>,
): Entry[] {
  const all = new Map<string, Entry>();
  for (const [key, record] of own) {
    const { asset, file } = record;
    all.set(key, {
      key,
      name: asset?.name ?? file?.name ?? "",
      shelf: asset ? shelfOf(asset.kind) : "document",
      bytes: asset ? bytesOf(asset) : (file?.bytes ?? 0),
      ...(asset && { asset }),
      ...(file && { file }),
      projects: [],
      tags: [...new Set([...(record.tags ?? []), ...(asset?.tags ?? [])])],
      favourite: record.favourite ?? false,
      collections: record.collections ?? [],
      own: true,
      addedAt: record.addedAt,
    });
  }
  for (const [id, index] of projects) {
    for (const { key, asset, uses, apart } of index.entries) {
      const here = { id, name: index.name, assetId: asset.id, uses };
      const entry = all.get(key);
      if (entry) {
        entry.projects.push(here);
        entry.colours ??= index.colours;
        // One of them may know its licence.
        if (entry.asset && !entry.asset.credit && asset.credit) {
          entry.asset = { ...entry.asset, credit: asset.credit } as Asset;
        }
        entry.tags = [...new Set([...entry.tags, ...(asset.tags ?? [])])];
        if (asset.addedAt && (!entry.addedAt || asset.addedAt < entry.addedAt) && !entry.own) {
          entry.addedAt = asset.addedAt;
        }
        continue;
      }
      all.set(key, {
        key,
        name: asset.name,
        shelf: shelfOf(asset.kind),
        bytes: bytesOf(asset),
        asset,
        ...(apart && { apart }),
        colours: index.colours,
        projects: [here],
        tags: [...(asset.tags ?? [])],
        favourite: false,
        collections: [],
        own: false,
        addedAt: asset.addedAt ?? "",
      });
    }
  }
  return [...all.values()];
}

export type Source =
  | { at: "all" | "favourites" | "recent" | "loose" | "templates" | "organisation" }
  | { at: "shelf"; shelf: Shelf }
  | { at: "collection" | "project" | "tag"; id: string };
export const SIZE_STEPS = {
  small: { name: "Under 1 MB", from: 0, to: 1e6 },
  medium: { name: "1 to 20 MB", from: 1e6, to: 20e6 },
  large: { name: "Over 20 MB", from: 20e6, to: Number.POSITIVE_INFINITY },
} as const;
export type SizeStep = keyof typeof SIZE_STEPS;
export type LicenceState = "known" | "unknown" | "ending";
export type Order = "new" | "name" | "size" | "uses";

export interface Query {
  source: Source;
  text: string;
  size: SizeStep | null;
  colour: string | null;
  licence: LicenceState | null;
  order: Order;
}

const usesOf = (e: Entry) => e.projects.reduce((n, p) => n + p.uses, 0);
const byName = (a: Entry, b: Entry) =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
const ORDERS: Record<Order, (a: Entry, b: Entry) => number> = {
  new: (a, b) => b.addedAt.localeCompare(a.addedAt) || byName(a, b),
  name: byName,
  size: (a, b) => b.bytes - a.bytes || byName(a, b),
  uses: (a, b) => usesOf(b) - usesOf(a) || byName(a, b),
};

export function inSource(e: Entry, source: Source, recent: ReadonlyMap<string, number>): boolean {
  switch (source.at) {
    case "all":
      return true;
    case "favourites":
      return e.favourite;
    case "recent":
      return recent.has(e.key);
    case "loose":
      return e.projects.length === 0;
    case "shelf":
      return e.shelf === source.shelf;
    case "collection":
      return e.collections.includes(source.id);
    case "project":
      return e.projects.some((p) => p.id === source.id);
    case "tag":
      return e.tags.includes(source.id);
    // Shown in their own way.
    case "templates":
    case "organisation":
      return false;
  }
}

export function find(
  entries: readonly Entry[],
  query: Query,
  help: {
    recent: ReadonlyMap<string, number>;
    coloursOf: (key: string) => readonly string[] | undefined;
    licenceOf: (e: Entry) => LicenceState;
  },
): Entry[] {
  const step = query.size && SIZE_STEPS[query.size];
  const found = entries.filter((e) => {
    if (!inSource(e, query.source, help.recent)) return false;
    if (step && (e.bytes < step.from || e.bytes >= step.to)) return false;
    if (query.licence && help.licenceOf(e) !== query.licence) return false;
    if (query.colour && !help.coloursOf(e.key)?.includes(query.colour)) return false;
    if (!query.text.trim()) return true;
    const more = [e.name, ...e.tags, ...e.projects.map((p) => p.name)];
    if (e.asset) return fits(e.asset, e.shelf, query.text, more);
    const text = `${more.join("\n")}\ndocument`.toLowerCase();
    return query.text
      .toLowerCase()
      .split(/\s+/)
      .every((w) => text.includes(w));
  });
  if (query.source.at === "recent") {
    return found.sort((a, b) => (help.recent.get(a.key) ?? 0) - (help.recent.get(b.key) ?? 0));
  }
  return found.sort(ORDERS[query.order]);
}
