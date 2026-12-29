/** What the Assets panel lists: every file of the project with its uses, and what is wrong with it. */
import type { Asset, RuneDocument } from "@rune/document";
import { canonical } from "../../assets/identity.ts";
import {
  bytesOf,
  KIND_NAMES,
  SHELF_NAMES,
  SHELVES,
  type Shelf,
  shelfOf,
} from "../../assets/kinds.ts";
import { countUses, isCopy, masksOf, usedAssets } from "../../assets/used.ts";
import { type LicenceFinding, licenceFindings } from "../../licences/check.ts";

export type Trouble = "unused" | "duplicate" | "missing" | "licence";
export type Sort = "new" | "name" | "size" | "uses";
export const SORT_NAMES: Record<Sort, string> = {
  new: "Newest",
  name: "Name",
  size: "Size",
  uses: "Uses",
};
export const TROUBLE_NAMES: Record<Trouble, string> = {
  unused: "Unused",
  duplicate: "Duplicates",
  missing: "Missing",
  licence: "Licence",
};

export interface Item {
  asset: Asset;
  shelf: Shelf;
  uses: number;
  bytes: number;
  troubles: ReadonlySet<Trouble>;
  licence: LicenceFinding | null;
  /** Its place in the project: later ones were added later. */
  order: number;
}

export function panelItems(
  doc: RuneDocument,
  { missing, today }: { missing: ReadonlySet<string>; today: string },
): Item[] {
  const all = Object.values(doc.assets);
  const [used, counts, masks] = [usedAssets(doc), countUses(doc), masksOf(doc.assets)];
  const licences = new Map(licenceFindings(doc, today).map((f) => [f.assetId, f]));
  const textures = texturesOf(doc);
  const shown = all.filter((a) => !masks.has(a.id) && !isCopy(a, doc.assets));
  const same = new Map<string, number>();
  for (const a of shown) same.set(canonical(a), (same.get(canonical(a)) ?? 0) + 1);
  // An adjusted copy counts for its original: people know both as one picture.
  const parts = new Map<string, Asset[]>();
  for (const a of all) {
    if (a.kind !== "image" || !a.edit) continue;
    parts.set(a.edit.source, [...(parts.get(a.edit.source) ?? []), a]);
  }
  return shown.map((asset, order) => {
    const copies = parts.get(asset.id) ?? [];
    const licence = licences.get(asset.id) ?? null;
    // Copies nothing shows keep neither themselves nor their original.
    const needed =
      (counts.get(asset.id) ?? 0) > 0 ||
      (used.has(asset.id) && !copies.some((c) => used.has(c.id))) ||
      copies.some((c) => used.has(c.id));
    const troubles = new Set<Trouble>();
    if (!needed) troubles.add("unused");
    if ((same.get(canonical(asset)) ?? 0) > 1) troubles.add("duplicate");
    if ("storage" in asset && missing.has(asset.storage.sha256)) troubles.add("missing");
    if (licence) troubles.add("licence");
    return {
      asset,
      shelf: textures.has(asset.id) ? "texture" : shelfOf(asset.kind),
      uses: counts.get(asset.id) ?? 0,
      bytes: bytesOf(asset) + copies.reduce((sum, c) => sum + bytesOf(c), 0),
      troubles,
      licence,
      order,
    };
  });
}

/** Pictures that lie on the surfaces of 3D objects, and nowhere else. */
function texturesOf(doc: RuneDocument): Set<string> {
  const out = new Set<string>();
  const scenes = Object.values(doc.scenes ?? {});
  if (scenes.length === 0) return out;
  const materials = JSON.stringify(scenes.map((s) => (s as { materials?: unknown }).materials));
  const { scenes: _, assets, ...rest } = doc;
  const elsewhere = usedAssets({ ...rest, assets } as RuneDocument);
  for (const [id, asset] of Object.entries(assets)) {
    if (asset.kind === "image" && !elsewhere.has(id) && materials.includes(`"${id}"`)) out.add(id);
  }
  return out;
}

export interface View {
  query: string;
  trouble: Trouble | null;
  tag: string | null;
  sort: Sort;
}

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/** Every word stands in the name, a tag, the author, the licence or the kind. */
export function fits(asset: Asset, shelf: Shelf, query: string, more: readonly string[] = []) {
  const wanted = words(query);
  if (wanted.length === 0) return true;
  const { credit } = asset;
  const text = [
    asset.name,
    ...(asset.tags ?? []),
    credit?.author ?? "",
    credit?.license ?? "",
    SHELF_NAMES[shelf],
    KIND_NAMES[asset.kind],
    ...more,
  ]
    .join("\n")
    .toLowerCase();
  return wanted.every((w) => text.includes(w));
}

const byName = (a: Item, b: Item) =>
  a.asset.name.localeCompare(b.asset.name, undefined, { numeric: true, sensitivity: "base" });
const ORDER: Record<Sort, (a: Item, b: Item) => number> = {
  new: (a, b) => b.order - a.order,
  name: byName,
  size: (a, b) => b.bytes - a.bytes || byName(a, b),
  uses: (a, b) => b.uses - a.uses || byName(a, b),
};

export function arrange(items: readonly Item[], view: View) {
  const list = items
    .filter(
      (i) =>
        (!view.trouble || i.troubles.has(view.trouble)) &&
        (!view.tag || i.asset.tags?.includes(view.tag)) &&
        fits(i.asset, i.shelf, view.query),
    )
    .sort(ORDER[view.sort]);
  return SHELVES.map((id) => ({
    id,
    label: SHELF_NAMES[id],
    items: list.filter((i) => i.shelf === id),
    ...((id === "font" || id === "sound") && { lines: true }),
  })).filter((g) => g.items.length > 0);
}

export const tagsOf = (assets: Iterable<Asset>): string[] =>
  [...new Set([...assets].flatMap((a) => a.tags ?? []))].sort((a, b) => a.localeCompare(b));
