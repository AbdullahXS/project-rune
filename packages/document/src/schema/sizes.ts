import { z } from "zod";
import { NodeIdSchema, PageIdSchema } from "./primitives.ts";

/** Marks a page as one size of another page's design. */
export const PageSizeSchema = z.strictObject({
  /** The master page. */
  of: PageIdSchema,
  /** Master node id to this size's node id. */
  links: z.record(NodeIdSchema, NodeIdSchema),
  /** Values of this size's nodes that no longer follow the master. */
  own: z.record(NodeIdSchema, z.array(z.string().max(100)).max(300)).optional(),
  /** Master nodes left out of this size. */
  removed: z.array(NodeIdSchema).max(2000).optional(),
});
export type PageSize = z.infer<typeof PageSizeSchema>;
