import { z } from "zod";
import { ColorValueSchema, SafeHrefSchema, tokenRef } from "./primitives.ts";

/** Longest text a node may hold, and the most formatted ranges in it. */
export const MAX_TEXT = 100000;
export const MAX_TEXT_RUNS = 5000;

/**
 * Formatting of one range of a node's plain text. `start` and `end` are UTF-16 offsets, `end`
 * excluded. The plain text stays the truth: a reader that ignores runs still shows every word.
 */
export const TextRunSchema = z
  .strictObject({
    start: z.number().int().min(0).max(MAX_TEXT),
    end: z.number().int().min(1).max(MAX_TEXT),
    weight: z.number().int().min(100).max(900).multipleOf(100).optional(),
    italic: z.boolean().optional(),
    underline: z.literal(true).optional(),
    strike: z.literal(true).optional(),
    color: ColorValueSchema.optional(),
    highlight: ColorValueSchema.optional(),
    /** Size as a multiple of the element's own, so it follows every screen size. */
    scale: z.number().min(0.05).max(20).optional(),
    font: tokenRef("font").optional(),
    script: z.enum(["super", "sub"]).optional(),
    href: SafeHrefSchema.optional(),
  })
  .refine((r) => r.start < r.end, { message: "A text range must not be empty" });
export type TextRun = z.infer<typeof TextRunSchema>;

export const TextRunsSchema = z
  .array(TextRunSchema)
  .max(MAX_TEXT_RUNS)
  .refine((runs) => runs.every((r, i) => i === 0 || runs[i - 1]!.end <= r.start), {
    message: "Text ranges must be sorted and must not overlap",
  });
