/** What a licence lets the person do. Licences that forbid use in business or changes are refused. */
export type Use = "free" | "credit" | "share" | "unknown";

export interface Licence {
  name: string;
  use: Use;
}

const REFUSED = /(^|[^a-z])(nc|nd)([^a-z]|$)|non-?commercial|no-?deriv|fair use|non-?free/;
const SHARE = /share-?alike|(^|[^a-z])sa([^a-z]|$)|gpl|gfdl|free documentation|odbl|mpl/;
const FREE = /cc0|cc-zero|public domain|^pd([^a-z]|$)|unlicense|no restrictions/;
const CREDIT = /(^|[^a-z])(cc[- ]by|mit|apache|bsd|isc|ofl|ufl|attribution)([^a-z]|$)|open font/;

/** `null` means the item is not offered at all. */
export function licenceOf(...texts: (string | undefined)[]): Licence | null {
  const given = texts.map((t) => t?.trim()).filter((t): t is string => Boolean(t));
  const all = given.join(" | ").toLowerCase();
  if (REFUSED.test(all)) return null;
  const name = (given[0] ?? "Licence unknown").slice(0, 200);
  const use: Use = SHARE.test(all)
    ? "share"
    : FREE.test(all)
      ? "free"
      : CREDIT.test(all)
        ? "credit"
        : "unknown";
  return { name, use };
}

/** Said before anything is downloaded, for the licences that ask something of the whole work. */
export function warningFor(licence: Licence): string | null {
  if (licence.use === "unknown") {
    return "The licence is not known. Check the source page before you use this.";
  }
  if (licence.use !== "share") return null;
  return /gpl/i.test(licence.name)
    ? "GPL: work that includes this may have to be released under the GPL."
    : "Share-alike: if you change this, you may have to share the result under the same licence.";
}
