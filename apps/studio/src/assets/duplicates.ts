/** The same file under several names, and one of them in the place of all. */
import { type Asset, type Operation, type RuneDocument, visitAssets } from "@rune/document";
import { samePicture } from "../stock/fit/phash.ts";
import { canonical } from "./identity.ts";
import { isCopy, masksOf } from "./used.ts";

type Doc = Pick<RuneDocument, "assets">;

/** Assets of one project with the same content. Fonts are left out: text names them by family. */
export function sameFiles(doc: Doc): Asset[][] {
  const masks = masksOf(doc.assets);
  const groups = new Map<string, Asset[]>();
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind === "font" || masks.has(asset.id) || isCopy(asset, doc.assets)) continue;
    const key = canonical(asset);
    groups.set(key, [...(groups.get(key) ?? []), asset]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export interface Seen {
  hash: string;
  ratio: number;
}

/**
 * Pictures that look alike though the files differ, as after saving one again or smaller. The
 * largest comes first. `seen` gives what is known of a file by its hash.
 */
export function alike(doc: Doc, seen: (sha256: string) => Seen | null): Asset[][] {
  const masks = masksOf(doc.assets);
  const pictures = Object.values(doc.assets).flatMap((a) => {
    if (a.kind !== "image" || masks.has(a.id) || isCopy(a, doc.assets)) return [];
    const look = seen(a.storage.sha256);
    return look ? [{ asset: a, look, size: a.storage.width * a.storage.height }] : [];
  });
  pictures.sort((a, b) => b.size - a.size);
  const taken = new Set<string>();
  const out: Asset[][] = [];
  for (const [i, first] of pictures.entries()) {
    if (taken.has(first.asset.id)) continue;
    const group = [first.asset];
    for (const next of pictures.slice(i + 1)) {
      if (taken.has(next.asset.id) || !samePicture(first.look, next.look)) continue;
      group.push(next.asset);
      taken.add(next.asset.id);
    }
    if (new Set(group.map(canonical)).size > 1) out.push(group);
  }
  return out;
}

/** Everything that shows one of `others` shows `keepId` instead, and the others go. */
export function mergeOps(
  doc: RuneDocument,
  keepId: string,
  others: readonly string[],
): Operation[] {
  const keep = doc.assets[keepId];
  const gone = others.flatMap((id) => {
    const asset = id === keepId ? undefined : doc.assets[id];
    return asset && asset.kind === keep?.kind ? [asset] : [];
  });
  if (!keep || gone.length === 0) return [];
  const shown = new Set<string>();
  // Adjusted pictures keep the very picture they were made from.
  const needed = new Set<string>();
  visitAssets(doc, (use, id) => {
    (use.at === "source" ? needed : shown).add(id);
    return undefined;
  });
  // What people wrote about the others is not lost.
  const tags = [...new Set(gone.flatMap((a) => a.tags ?? []))].filter(
    (t) => !keep.tags?.includes(t),
  );
  const credit = keep.credit ? undefined : gone.find((a) => a.credit)?.credit;
  return [
    ...gone.flatMap(({ id: assetId }): Operation[] => [
      ...(shown.has(assetId)
        ? [{ type: "asset.swap", params: { assetId, withId: keepId } } as Operation]
        : []),
      ...(needed.has(assetId) ? [] : [{ type: "asset.remove", params: { assetId } } as Operation]),
    ]),
    ...(tags.length > 0 || credit
      ? [
          {
            type: "asset.describe",
            params: {
              assetIds: [keepId],
              ...(tags.length > 0 && { addTags: tags.slice(0, 50 - (keep.tags?.length ?? 0)) }),
              ...(credit && { credit }),
            },
          } as Operation,
        ]
      : []),
  ];
}

export function keepOneOps(doc: RuneDocument, keepId: string): Operation[] {
  const keep = doc.assets[keepId];
  if (!keep) return [];
  const group = sameFiles(doc).find((g) => g.includes(keep)) ?? [];
  return mergeOps(
    doc,
    keepId,
    group.map((a) => a.id),
  );
}
