/**
 * What the person says about files on this device, and files that belong to no project yet. Whatever
 * has a record here is named by it, so its files are kept.
 */
import { type Asset, AssetSchema } from "@rune/document";
import { z } from "zod";
import { getPlatform } from "../platform/index.ts";
import type { RecordStore } from "../platform/types.ts";
import { canonical, identityOf } from "./identity.ts";

export const MINE = "my-assets";
const COLLECTIONS = "asset-collections";

/** A file no design can show: a contract, a brief, a table. */
const PlainFileSchema = z.strictObject({
  name: z.string().min(1).max(200),
  mime: z.string().max(200),
  bytes: z.number().int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type PlainFile = z.infer<typeof PlainFileSchema>;

const OwnSchema = z.strictObject({
  v: z.literal(1),
  asset: AssetSchema.optional(),
  file: PlainFileSchema.optional(),
  favourite: z.boolean().optional(),
  collections: z.array(z.string().max(64)).max(500).optional(),
  tags: z.array(z.string().min(1).max(40)).max(50).optional(),
  addedAt: z.string().max(40),
});
export type Own = z.infer<typeof OwnSchema>;

const CollectionSchema = z.strictObject({
  v: z.literal(1),
  name: z.string().min(1).max(80),
  createdAt: z.string().max(40),
});
export interface Collection {
  id: string;
  name: string;
}

const records = (): RecordStore => getPlatform().records;

/** Records nobody can read are left alone and left out. */
export async function ownRecords(): Promise<Map<string, Own>> {
  const out = new Map<string, Own>();
  for (const { key, value } of await records().list(MINE)) {
    const parsed = OwnSchema.safeParse(value);
    if (parsed.success && (parsed.data.asset || parsed.data.file)) out.set(key, parsed.data);
  }
  return out;
}

export async function collections(): Promise<Collection[]> {
  const all = await records().list(COLLECTIONS);
  return all
    .flatMap(({ key, value }) => {
      const parsed = CollectionSchema.safeParse(value);
      return parsed.success ? [{ id: key, name: parsed.data.name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveCollection(name: string, id?: string): Promise<string> {
  const key = id ?? crypto.randomUUID();
  const old = id ? CollectionSchema.safeParse(await records().get(COLLECTIONS, id)) : null;
  await records().put(COLLECTIONS, key, {
    v: 1,
    name: name.trim().slice(0, 80),
    createdAt: old?.success ? old.data.createdAt : new Date().toISOString(),
  });
  return key;
}

/** The files in it stay. */
export async function removeCollection(id: string): Promise<void> {
  for (const [key, own] of await ownRecords()) {
    if (own.collections?.includes(id)) {
      await change(key, { ...own, collections: own.collections.filter((c) => c !== id) });
    }
  }
  await records().remove(COLLECTIONS, id);
}

/** What a change says about one file. Undefined stays as it is. */
export interface Patch {
  favourite?: boolean;
  addTags?: readonly string[];
  removeTags?: readonly string[];
  addTo?: string;
  removeFrom?: string;
  /** Kept though no project uses it. */
  keep?: boolean;
  credit?: Asset["credit"] | null;
}

export function patched(own: Own, patch: Patch): Own {
  const tags = new Set(own.tags);
  for (const t of patch.addTags ?? []) tags.add(t);
  for (const t of patch.removeTags ?? []) tags.delete(t);
  const lists = new Set(own.collections);
  if (patch.addTo) lists.add(patch.addTo);
  if (patch.removeFrom) lists.delete(patch.removeFrom);
  const next: Own = { v: 1, addedAt: own.addedAt };
  if (own.file) next.file = own.file;
  if (own.asset) {
    const { credit, ...asset } = own.asset;
    const now = patch.credit === undefined ? credit : (patch.credit ?? undefined);
    next.asset = { ...asset, ...(now && { credit: now }) } as Asset;
  }
  if (patch.favourite ?? own.favourite) next.favourite = true;
  if (tags.size > 0) next.tags = [...tags].slice(0, 50);
  if (lists.size > 0) next.collections = [...lists];
  return next;
}

const change = (key: string, own: Own) => records().put(MINE, key, own);

/** `asset` is what a record is begun with when there is none yet. */
export async function describeOwn(
  key: string,
  asset: Asset | undefined,
  patch: Patch,
): Promise<void> {
  const parsed = OwnSchema.safeParse(await records().get(MINE, key));
  if (!parsed.success && !asset) return;
  const own: Own = parsed.success
    ? parsed.data
    : {
        v: 1,
        asset: asset as Asset,
        addedAt: asset?.addedAt ?? new Date().toISOString(),
        ...(asset?.tags && { tags: [...asset.tags] }),
      };
  await change(key, patched(own, patch));
}

/** Projects that use its files keep them. */
export const forget = (key: string): Promise<void> => records().remove(MINE, key);

/**
 * Adds files that belong to no project. From the moment one is stored until its record names it,
 * nothing may clear it away. Returns the keys and what could not be added.
 */
export async function addToMine(
  files: readonly File[],
  patch: Patch = {},
): Promise<{ keys: string[]; problems: string[] }> {
  const { readFile } = await import("../editor/assets/asset-commands.ts");
  const { thumbFromFile } = await import("./thumbs.ts");
  const { blobs } = getPlatform();
  const keys: string[] = [];
  const problems: string[] = [];
  const letGo = blobs.holdForEditor();
  try {
    for (const file of files) {
      const plain = isPlain(file);
      const result = plain ? await readPlain(file) : await readFile(file);
      if (!result.ok) {
        problems.push(result.message);
        continue;
      }
      if ("file" in result) {
        const key = result.file.sha256;
        const old = OwnSchema.safeParse(await records().get(MINE, key));
        const own: Own = old.success
          ? old.data
          : { v: 1, file: result.file, addedAt: new Date().toISOString() };
        await change(key, patched(own, patch));
        keys.push(key);
        continue;
      }
      const key = await identityOf(result.asset);
      await describeOwn(key, { ...result.asset, addedAt: new Date().toISOString() }, patch);
      thumbFromFile(result.asset, file);
      keys.push(key);
      if (result.note) problems.push(result.note);
    }
  } finally {
    letGo();
  }
  return { keys, problems };
}

const PLAIN =
  /\.(pdf|txt|md|csv|tsv|json|docx?|xlsx?|pptx?|odt|ods|odp|rtf|ai|eps|psd|indd|idml|sketch|fig|zip)$/i;
export const PLAIN_ACCEPT =
  ".pdf,.txt,.md,.csv,.docx,.xlsx,.pptx,.odt,.ods,.odp,.rtf,.ai,.eps,.psd,.idml,.zip".split(",");
export const isPlain = (file: File) => PLAIN.test(file.name);
const MAX_PLAIN = 500 * 1024 * 1024;

async function readPlain(
  file: File,
): Promise<{ ok: true; file: PlainFile } | { ok: false; message: string }> {
  if (file.size === 0) return { ok: false, message: `${file.name}: is empty.` };
  if (file.size > MAX_PLAIN) return { ok: false, message: `${file.name}: is larger than 500 MB.` };
  const mime = file.type || "application/octet-stream";
  // In pieces, so that a large one is never whole in memory.
  const { sha256, size } = await getPlatform().blobs.putFile(file, mime);
  return { ok: true, file: { name: file.name.slice(0, 200), mime, bytes: size, sha256 } };
}

// ── used lately ───────────────────────────────────────────────────────────────
const RECENT = "rune.assets.recent";
const RECENT_LIMIT = 60;

export function recent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function noteUse(key: string): void {
  try {
    const next = [key, ...recent().filter((k) => k !== key)].slice(0, RECENT_LIMIT);
    localStorage.setItem(RECENT, JSON.stringify(next));
  } catch {
    // A convenience only.
  }
}

/** The asset as a project takes it: a new one there, unless the project has the same file. */
export function forProject(
  own: Pick<Own, "asset" | "tags">,
  assets: Record<string, Asset>,
  id: string,
) {
  const asset = own.asset as Asset;
  const same = Object.values(assets).find(
    (a) => a.kind === asset.kind && canonical(a) === canonical(asset),
  );
  if (same) return { asset: same, isNew: false };
  const tags = [...new Set([...(asset.tags ?? []), ...(own.tags ?? [])])].slice(0, 50);
  const { tags: _, ...rest } = asset;
  return {
    asset: { ...rest, id, ...(tags.length > 0 && { tags }) } as Asset,
    isNew: true,
  };
}
