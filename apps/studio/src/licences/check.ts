/** What is unknown or has ended about the licences in a project. For export, Quality and sending. */
import type { Asset, RuneDocument } from "@rune/document";
import { isCopy, masksOf } from "../assets/used.ts";

export interface LicenceFinding {
  assetId: string;
  /** Of the asset, for lists. */
  name: string;
  /** `ending`: it ends within `SOON` days. */
  kind: "unknown" | "ended" | "ending";
  /** The last day it allows, as YYYY-MM-DD. Set on `ended` and `ending`. */
  until?: string;
}

export const SOON = 30;
/** Written as the licence of what came from an address that says nothing about one. */
export const UNKNOWN = "Licence unknown";

/** The day in the person's own time zone, as YYYY-MM-DD. */
export function dayOf(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

function findingOf(asset: Asset, today: string): LicenceFinding | null {
  const { id: assetId, name, credit } = asset;
  const until = credit?.until;
  if (until && until < today) return { assetId, name, kind: "ended", until };
  if (until && daysBetween(today, until) <= SOON) return { assetId, name, kind: "ending", until };
  // What Rune made itself, or the person drew here, needs no licence.
  const made = "origin" in asset && (asset.origin === "generated" || asset.origin === "drawn");
  const licence = credit?.license?.trim();
  return (licence && licence !== UNKNOWN) || (made && !licence)
    ? null
    : { assetId, name, kind: "unknown" };
}

const ORDER = ["ended", "ending", "unknown"];

/**
 * All assets of a project, what has ended first. `today` as YYYY-MM-DD, see `dayOf`. A picture
 * adjusted here is named once, as its original; masks are part of the picture they cut out.
 */
/** A corrected picture is named as its original, unless it has a licence of its own. */
const saidByOriginal = (asset: Asset, assets: RuneDocument["assets"]): boolean => {
  if (asset.kind !== "image" || !isCopy(asset, assets)) return false;
  const original = assets[asset.edit?.source ?? ""];
  return !asset.credit || JSON.stringify(asset.credit) === JSON.stringify(original?.credit);
};

export function licenceFindings(
  { assets }: Pick<RuneDocument, "assets">,
  today: string,
): LicenceFinding[] {
  const masks = masksOf(assets);
  return Object.values(assets)
    .filter((asset) => !masks.has(asset.id) && !saidByOriginal(asset, assets))
    .flatMap((asset) => findingOf(asset, today) ?? [])
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}
