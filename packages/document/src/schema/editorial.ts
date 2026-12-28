/** Books and other long documents: parent pages, page numbers, linked boxes, data, contents. */
import { z } from "zod";
import {
  AssetIdSchema,
  ColorValueSchema,
  NodeIdSchema,
  PageIdSchema,
  SafeHrefSchema,
  tokenRef,
} from "./primitives.ts";

/** Changes one page makes to one element of its parent page. The rest keeps following. */
export const ParentOverrideSchema = z.strictObject({
  text: z.string().max(10000).optional(),
  href: SafeHrefSchema.optional(),
  assetId: AssetIdSchema.optional(),
  hidden: z.boolean().optional(),
});
export type ParentOverride = z.infer<typeof ParentOverrideSchema>;

export const PageParentSchema = z.strictObject({
  pageId: PageIdSchema,
  overrides: z.record(NodeIdSchema, ParentOverrideSchema).optional(),
});
export type PageParent = z.infer<typeof PageParentSchema>;

export const NUMBER_STYLES = ["decimal", "lower-roman", "upper-roman", "upper-alpha"] as const;
export type NumberStyle = (typeof NUMBER_STYLES)[number];
/** Numbering that begins on this page and holds until another page begins its own. */
export const PageNumberingSchema = z.strictObject({
  start: z.number().int().min(1).max(99999).optional(),
  style: z.enum(NUMBER_STYLES).optional(),
});
export type PageNumbering = z.infer<typeof PageNumberingSchema>;

/** Lines that text of several boxes stands on, in page pixels. */
export const BaselineGridSchema = z.strictObject({
  start: z.number().min(0).max(2000),
  step: z.number().min(4).max(400),
});
export type BaselineGrid = z.infer<typeof BaselineGridSchema>;

/** Optional parts of a page, spread into the page's own schema. */
export const pageEditorialShape = {
  /** Its elements appear on the pages that name it. It is never a page of the output itself. */
  role: z.literal("parent").optional(),
  parent: PageParentSchema.optional(),
  numbering: PageNumberingSchema.optional(),
  baseline: BaselineGridSchema.optional(),
};

export const FlowIdSchema = z.string().regex(/^w_[A-Za-z0-9]{6,32}$/);
export const MAX_FLOW_BOXES = 200;
/**
 * One text or table that runs through several boxes. The first box holds all of it; the others
 * take what does not fit in those before them.
 */
export const FlowSchema = z.strictObject({
  id: FlowIdSchema,
  boxes: z.array(NodeIdSchema).min(2).max(MAX_FLOW_BOXES),
});
export type Flow = z.infer<typeof FlowSchema>;

export const DATA_LIMITS = { rows: 2000, columns: 60, cell: 2000 } as const;
/** Records that make many designs from one. `{{Column}}` in a text shows a record's value. */
export const DataTableSchema = z
  .strictObject({
    name: z.string().max(200),
    columns: z.array(z.string().min(1).max(100)).min(1).max(DATA_LIMITS.columns),
    rows: z
      .array(z.array(z.string().max(DATA_LIMITS.cell)).max(DATA_LIMITS.columns))
      .max(DATA_LIMITS.rows),
  })
  .refine((d) => new Set(d.columns).size === d.columns.length, {
    message: "Columns need different names",
  })
  .refine((d) => d.rows.every((r) => r.length === d.columns.length), {
    message: "Every record needs a value for each column",
  });
export type DataTable = z.infer<typeof DataTableSchema>;

/** A table of contents, held by a frame (`props.contents`) and written from the text styles. */
export const ContentsSchema = z.strictObject({
  levels: z
    .array(
      z.strictObject({
        /** Text in this style is listed. */
        style: tokenRef("text"),
        /** How the entry itself looks. */
        look: tokenRef("text").optional(),
        indent: z.number().min(0).max(1000).optional(),
      }),
    )
    .min(1)
    .max(6),
  numbers: z.boolean().optional(),
  /** What leads the eye to the page number. */
  leader: z.enum(["dots", "line", "none"]).optional(),
  gap: z.number().min(0).max(200).optional(),
  color: ColorValueSchema.optional(),
});
export type Contents = z.infer<typeof ContentsSchema>;
