import { z } from "zod";
import { operationSchema } from "./ops/registry.ts";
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

/** JSON Schema for one operation `{ type, params }` (AI tool definitions, backend pre-validation). */
export function operationsJsonSchema(): Record<string, unknown> {
  return {
    $id: "https://schemas.rune.dev/operations.v1.json",
    title: "Rune operation v1",
    ...z.toJSONSchema(operationSchema(), OPTIONS),
  };
}

/** Every generated schema file, keyed by file name under `schemas/`. */
export function generatedSchemas(): Record<string, Record<string, unknown>> {
  return {
    "document.schema.json": documentJsonSchema(),
    "operations.schema.json": operationsJsonSchema(),
  };
}
