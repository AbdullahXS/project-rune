/** The licences the project records for what it uses, and which of them have run out. */
import { assetUses, type RuneDocument } from "@rune/document";

export interface Licence {
  assetId: string;
  name: string;
  licence: string;
  until: string;
  expired: boolean;
}

/** `today` is YYYY-MM-DD; a licence holds through its last day. */
export function licences(doc: RuneDocument, today: string): Licence[] {
  return Object.values(doc.assets).flatMap((asset) => {
    const credit = "credit" in asset ? asset.credit : undefined;
    if (!credit?.license || assetUses(doc, asset.id).length === 0) return [];
    const until = credit.until ?? "";
    return [
      {
        assetId: asset.id,
        name: asset.name,
        licence: credit.license,
        until,
        expired: until !== "" && until < today,
      },
    ];
  });
}

export const today = (): string => new Date().toLocaleDateString("sv-SE");
