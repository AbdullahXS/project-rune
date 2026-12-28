import { z } from "zod";
import type { JsonSchema } from "./providers/types.ts";

/** Services refuse most limits, so these stay with Rune, which checks every answer against them. */
const KEPT = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const",
  "anyOf",
  "description",
]);

function strip(value: unknown, names = false): unknown {
  if (Array.isArray(value)) return value.map((v) => strip(v));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => names || KEPT.has(key))
      .map(([key, v]) => [key, key === "enum" ? v : strip(v, key === "properties")]),
  );
}

const made = new WeakMap<z.ZodType, JsonSchema>();
/** The form of an answer as the service is told it. */
export function wire(schema: z.ZodType): JsonSchema {
  let out = made.get(schema);
  if (!out) {
    out = strip(z.toJSONSchema(schema, { io: "input" })) as JsonSchema;
    made.set(schema, out);
  }
  return out;
}
