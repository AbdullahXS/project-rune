import type { z } from "zod";

type ZodIssue = z.core.$ZodIssue;

/** The value at a path, or undefined. Reads own properties only. */
function valueAt(value: unknown, path: readonly PropertyKey[]): unknown {
  let at = value;
  for (const key of path) {
    if (typeof at !== "object" || at === null || !Object.hasOwn(at, key)) return undefined;
    at = (at as Record<PropertyKey, unknown>)[key];
  }
  return at;
}

const isWord = (value: unknown) => typeof value === "string" && /^[A-Za-z][\w-]*$/.test(value);

/**
 * Whether what a check found is only that the file knows more than this version: names of fields
 * and words of a choice that do not exist here yet. Every value that is known has to be right, so
 * a file that is really broken is not taken for a newer one.
 */
export function onlyNewer(input: unknown, issues: readonly ZodIssue[]): boolean {
  return (
    issues.length > 0 &&
    issues.every((issue) => {
      if (issue.code === "unrecognized_keys") return true;
      const value = valueAt(input, issue.path);
      if (issue.code === "invalid_value") return issue.values.length > 1 && isWord(value);
      if (issue.code !== "invalid_union") return false;
      // A kind of thing that is not known, told apart by one of its fields.
      if (issue.errors.length === 0) return isWord(value);
      // None of the alternatives fits, but one of them would without what is new.
      return issue.errors.some((branch) => onlyNewer(value, branch));
    })
  );
}
