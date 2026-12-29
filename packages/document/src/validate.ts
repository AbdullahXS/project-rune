import { checkIntegrity, type Issue } from "./integrity.ts";
import { onlyNewer } from "./newer.ts";
import { DocumentSchema, type RuneDocument } from "./schema/document.ts";

export type ValidationResult =
  | { ok: true; doc: RuneDocument }
  | {
      ok: false;
      issues: Issue[];
      /** All that is wrong is that it has fields or kinds this version does not know. */
      newer?: true;
    };

/** Full validation: Zod schema, then semantic integrity (tree, references, uniqueness). */
export function validateDocument(input: unknown): ValidationResult {
  const parsed = DocumentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      ...(onlyNewer(input, parsed.error.issues) && { newer: true as const }),
      issues: parsed.error.issues.slice(0, 50).map((issue) => ({
        code: "schema",
        message: issue.message,
        path: issue.path.join("."),
      })),
    };
  }
  const issues = checkIntegrity(parsed.data);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, doc: parsed.data };
}
