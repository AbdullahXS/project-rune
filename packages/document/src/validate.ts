import { checkIntegrity, type Issue } from "./integrity.ts";
import { DocumentSchema, type RuneDocument } from "./schema/document.ts";

export type ValidationResult = { ok: true; doc: RuneDocument } | { ok: false; issues: Issue[] };

/** Full validation: Zod schema, then semantic integrity (tree, references, uniqueness). */
export function validateDocument(input: unknown): ValidationResult {
  const parsed = DocumentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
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
