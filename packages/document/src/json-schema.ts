import { z } from "zod";
import { DocumentSchema } from "./schema/document.ts";

const OPTIONS = { target: "draft-2020-12", unrepresentable: "throw", reused: "ref" } as const;

/** JSON Schema for a whole `.rune` document (consumed by the Python backend). */
export function documentJsonSchema(): Record<string, unknown> {
  return {
    $id: "https://schemas.rune.dev/document.v1.json",
    title: "Rune document v1",
    ...z.toJSONSchema(DocumentSchema, OPTIONS),
  };
}

/** Every generated schema file, keyed by file name under `schemas/`. */
export function generatedSchemas(): Record<string, Record<string, unknown>> {
  return { "document.schema.json": documentJsonSchema() };
}
