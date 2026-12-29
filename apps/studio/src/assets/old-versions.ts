/** What earlier versions of a project need, and how one is read whose unused files are gone. */
import { type Asset, assetFiles, loadDocument, type RuneDocument } from "@rune/document";
import type { BlobStore, VersionInfo, VersionStore } from "../platform/types.ts";
import { referencedHashes } from "../platform/web-blobs.ts";
import { notHere } from "./missing.ts";
import { unusedAssets } from "./used.ts";

/** A version nobody asked for. One that was named, or made before a restore, keeps all it lists. */
const isAutomatic = (v: VersionInfo): boolean => v.reason === "auto" && !v.label;

const filesOf = (asset: Asset | undefined) => (asset ? assetFiles(asset).map((f) => f.sha256) : []);

/**
 * The files an automatic version lists, but shows nowhere. Empty for every other version, and for
 * one that cannot be read: what it needs is not known, so all its files stay.
 */
export async function listedOnly(
  store: Pick<VersionStore, "get">,
  projectId: string,
  version: VersionInfo,
): Promise<Set<string>> {
  if (!isAutomatic(version)) return new Set();
  let doc: RuneDocument;
  try {
    const loaded = loadDocument(await store.get(projectId, version.id));
    if (!loaded.ok) return new Set();
    doc = loaded.doc;
  } catch {
    return new Set();
  }
  const unused = new Set(unusedAssets(doc));
  const assets = Object.fromEntries(Object.entries(doc.assets).filter(([id]) => !unused.has(id)));
  const needed = new Set<string>();
  referencedHashes({ ...doc, assets }, needed);
  const free = [...unused].flatMap((id) => filesOf(doc.assets[id]));
  return new Set(free.filter((sha) => !needed.has(sha)));
}

const madeFrom = (asset: Asset): string[] =>
  asset.kind === "image" && asset.edit
    ? [asset.edit.source, ...(asset.edit.adjust.mask ? [asset.edit.adjust.mask.asset] : [])]
    : [];

/**
 * An earlier version without the entries that nothing in it uses and whose file is gone. What it
 * uses stays, and is shown as a missing file.
 */
export async function withoutLost(
  doc: RuneDocument,
  blobs?: Pick<BlobStore, "has">,
): Promise<RuneDocument> {
  const unused = unusedAssets(doc);
  if (unused.length === 0) return doc;
  const gone = await notHere(
    unused.flatMap((id) => filesOf(doc.assets[id])),
    blobs,
  );
  const lost = new Set(unused.filter((id) => filesOf(doc.assets[id]).some((f) => gone.has(f))));
  // A picture that stays needs the one it was made from, and that one may be made from another.
  const stays = Object.values(doc.assets).filter((a) => !lost.has(a.id));
  for (const asset of stays) {
    for (const id of madeFrom(asset)) {
      const source = doc.assets[id];
      if (source && lost.delete(id)) stays.push(source);
    }
  }
  if (lost.size === 0) return doc;
  const assets = Object.fromEntries(Object.entries(doc.assets).filter(([id]) => !lost.has(id)));
  return { ...doc, assets };
}

/** The same for a version as it is stored. What cannot be read, or lacks nothing, stays as it is. */
export async function storedWithoutLost(
  stored: unknown,
  blobs: Pick<BlobStore, "has">,
): Promise<unknown> {
  const loaded = loadDocument(stored);
  if (!loaded.ok) return stored;
  const kept = await withoutLost(loaded.doc, blobs);
  return kept === loaded.doc ? stored : kept;
}
