/** Which assets of a project something in it needs. */
import { type Asset, type Operation, type RuneDocument, visitAssets } from "@rune/document";

const ID = /"(a_[A-Za-z0-9]{6,32})"/g;
type Doc = Pick<RuneDocument, "assets">;

/** Unchanged parts of a design stay the same objects, so each is read once however often one asks. */
const seen = new WeakMap<object, readonly string[]>();
function idsIn(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null) return [];
  let ids = seen.get(value);
  if (!ids) {
    ids = [...new Set([...JSON.stringify(value).matchAll(ID)].map((m) => m[1] as string))];
    seen.set(value, ids);
  }
  return ids;
}

/** These hold one entry for each element, page, film and so on. */
const LARGE = new Set(["nodes", "pages", "compositions", "scenes", "components"]);

/**
 * Asset ids that stand anywhere in the design. Read as text, so that a place nobody has listed yet
 * keeps its file as well.
 */
export function usedAssets(doc: Doc): Set<string> {
  const { assets, ...rest } = doc;
  const used = new Set<string>();
  const add = (ids: readonly string[]) => {
    for (const id of ids) if (Object.hasOwn(assets, id)) used.add(id);
  };
  for (const [key, value] of Object.entries(rest)) {
    if (LARGE.has(key) && typeof value === "object" && value) {
      for (const [name, entry] of Object.entries(value)) {
        add([name]);
        add(idsIn(entry));
      }
    } else add(idsIn(value));
  }
  // An adjusted picture needs the file it was made from, and that one may be adjusted as well.
  for (const id of used) {
    const asset = assets[id];
    if (asset?.kind !== "image" || !asset.edit) continue;
    add([asset.edit.source, ...(asset.edit.adjust.mask ? [asset.edit.adjust.mask.asset] : [])]);
  }
  return used;
}

export const unusedAssets = (doc: Doc): string[] => {
  const used = usedAssets(doc);
  return Object.keys(doc.assets).filter((id) => !used.has(id));
};

/** Places for each asset. An adjusted copy counts for its original: people know both as one. */
export function countUses(doc: Parameters<typeof visitAssets>[0]): Map<string, number> {
  const places = new Map<string, Set<string>>();
  visitAssets(doc, (use, id) => {
    if (use.at === "source") return undefined;
    const asset = doc.assets[id];
    const shown =
      asset?.kind === "image" && asset.edit && doc.assets[asset.edit.source]
        ? asset.edit.source
        : id;
    const keys = places.get(shown) ?? new Set();
    keys.add(`${id} ${use.key}`);
    places.set(shown, keys);
    return undefined;
  });
  return new Map([...places].map(([id, keys]) => [id, keys.size]));
}

/** Removes them in an order that works: what was made from a picture goes before the picture. */
export function removeOps(doc: Doc, ids: Iterable<string>): Operation[] {
  const left = new Set(ids);
  const sourcesOf = (id: string) => {
    const asset = doc.assets[id];
    if (asset?.kind !== "image" || !asset.edit) return [];
    return [asset.edit.source, asset.edit.adjust.mask?.asset ?? ""];
  };
  const out: Operation[] = [];
  while (left.size > 0) {
    const needed = new Set([...left].flatMap(sourcesOf));
    const free = [...left].filter((id) => !needed.has(id));
    // Pictures made from each other cannot be; if a damaged project says so, both stay.
    if (free.length === 0) break;
    for (const assetId of free) {
      left.delete(assetId);
      if (doc.assets[assetId]) out.push({ type: "asset.remove", params: { assetId } });
    }
  }
  return out;
}

/** Masks belong to the picture they cut out; nobody looks for one in a list. */
export function masksOf(assets: RuneDocument["assets"]): Set<string> {
  const out = new Set<string>();
  for (const a of Object.values(assets)) {
    if (a.kind === "image" && a.edit?.adjust.mask) out.add(a.edit.adjust.mask.asset);
  }
  return out;
}

/** An adjusted picture whose original is there too: both are shown once, as that original. */
export const isCopy = (asset: Asset, assets: RuneDocument["assets"]): boolean =>
  asset.kind === "image" && Boolean(asset.edit && assets[asset.edit.source]);
