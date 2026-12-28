import { z } from "zod";
import { ColorValueSchema } from "./primitives.ts";

/** What an element may become: ranges instead of a plain lock, and why. */
export const NodeRulesSchema = z.strictObject({
  /** Allowed type size in pixels. */
  size: z
    .strictObject({
      min: z.number().min(1).max(1000).optional(),
      max: z.number().min(1).max(1000).optional(),
    })
    .refine((s) => s.min === undefined || s.max === undefined || s.min <= s.max, {
      message: "The smallest size is above the largest",
    })
    .optional(),
  /** Most lines the text may take. */
  lines: z.number().int().min(1).max(100).optional(),
  /** The only colours it may use. */
  colors: z.array(ColorValueSchema).min(1).max(24).optional(),
  note: z.string().max(300).optional(),
});
export type NodeRules = z.infer<typeof NodeRulesSchema>;
