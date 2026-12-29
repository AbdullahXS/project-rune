/** The licence details of one or several assets, as one form. Fields that differ stay as they are. */
import type { Asset } from "@rune/document";

type Credit = NonNullable<Asset["credit"]>;
export type Proof = NonNullable<Credit["proof"]>;
export const FIELDS = ["author", "license", "sourceUrl", "until", "note"] as const;
export type Field = (typeof FIELDS)[number];
/** `null`: they differ, and nobody has changed that yet. */
export type Form = Record<Field, string | null> & { proof: Proof | null | "mixed" };

export function formOf(assets: readonly Asset[]): Form {
  const same = (field: Field) => {
    const values = new Set(assets.map((a) => a.credit?.[field] ?? ""));
    return values.size > 1 ? null : ([...values][0] ?? "");
  };
  const proofs = new Set(assets.map((a) => a.credit?.proof?.sha256 ?? ""));
  return {
    author: same("author"),
    license: same("license"),
    sourceUrl: same("sourceUrl"),
    until: same("until"),
    note: same("note"),
    proof: proofs.size > 1 ? "mixed" : (assets[0]?.credit?.proof ?? null),
  };
}

export interface CreditChange {
  credit?: Partial<Credit>;
  clearCredit?: (keyof Credit)[];
}

/** Only what was changed. Null when nothing was. */
export function changeOf(before: Form, after: Form): CreditChange | null {
  const credit: Partial<Credit> = {};
  const clear: (keyof Credit)[] = [];
  for (const field of FIELDS) {
    const value = after[field]?.trim() ?? null;
    if (value === null || value === before[field]) continue;
    if (value) credit[field] = value;
    else clear.push(field);
  }
  if (after.proof !== before.proof && after.proof !== "mixed") {
    if (after.proof) credit.proof = after.proof;
    else clear.push("proof");
  }
  const some = Object.keys(credit).length > 0;
  if (!some && clear.length === 0) return null;
  return { ...(some && { credit }), ...(clear.length > 0 && { clearCredit: clear }) };
}

export function problemWith(form: Form): Partial<Record<Field, string>> {
  const out: Partial<Record<Field, string>> = {};
  const url = form.sourceUrl?.trim();
  if (url && !/^https:\/\/[^\s<>"']+$/.test(url)) out.sourceUrl = "Must begin with https://";
  if (form.until && !/^\d{4}-\d\d-\d\d$/.test(form.until)) out.until = "Not a date";
  return out;
}

/** Offered while typing; anything else can be written as well. */
export const COMMON = [
  "Own work",
  "Made for this project",
  "Bought, single use",
  "Bought, extended",
  "CC0 1.0",
  "CC BY 4.0",
  "CC BY-SA 4.0",
  "SIL Open Font License 1.1",
  "MIT",
  "Apache 2.0",
  "Public domain",
];
