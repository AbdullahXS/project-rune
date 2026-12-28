import { z } from "zod";
import { ColorValueSchema, TokenKeySchema } from "./primitives.ts";
import { BORDER_STYLE_VALUES } from "./style.ts";
import { TextRunsSchema } from "./text.ts";

export const TABLE_LIMITS = { columns: 50, rows: 1000, cells: 5000, text: 2000 } as const;

export const CELL_ALIGN = ["left", "center", "right", "justify"] as const;
export const CELL_VERTICAL = ["top", "middle", "bottom"] as const;

/** The look of a cell. A named style and the cell itself both use it; the cell wins. */
export const CellLookSchema = z
  .strictObject({
    fill: ColorValueSchema,
    color: ColorValueSchema,
    align: z.enum(CELL_ALIGN),
    vertical: z.enum(CELL_VERTICAL),
    weight: z.number().int().min(100).max(900).multipleOf(100),
    italic: z.boolean(),
    /** Size as a multiple of the table's text. */
    scale: z.number().min(0.25).max(8),
  })
  .partial();
export type CellLook = z.infer<typeof CellLookSchema>;

export const TableCellSchema = z.strictObject({
  text: z.string().max(TABLE_LIMITS.text),
  runs: TextRunsSchema.optional(),
  /** Cells it covers to the right and below, itself included. */
  colSpan: z.number().int().min(2).max(TABLE_LIMITS.columns).optional(),
  rowSpan: z.number().int().min(2).max(TABLE_LIMITS.rows).optional(),
  /** A named style of this table. */
  style: TokenKeySchema.optional(),
  look: CellLookSchema.optional(),
});
export type TableCell = z.infer<typeof TableCellSchema>;

export const TABLE_LINES = ["all", "rows", "outer", "none"] as const;

/**
 * A table of text, held by a frame (`props.table`). Every row has a cell for every column; the
 * cells under a merged one stay in place, empty and unseen.
 */
export const TableSchema = z.strictObject({
  /** Widths are shares of the table's width, so the table can be resized as a whole. */
  columns: z
    .array(z.strictObject({ width: z.number().min(0.01).max(100000) }))
    .min(1)
    .max(TABLE_LIMITS.columns),
  rows: z
    .array(
      z.strictObject({
        /** The least height in pixels. */
        height: z.number().min(0).max(5000).optional(),
        cells: z.array(TableCellSchema).min(1).max(TABLE_LIMITS.columns),
      }),
    )
    .min(1)
    .max(TABLE_LIMITS.rows),
  /** Rows at the top that head the columns, repeated wherever the table goes on. */
  headerRows: z.number().int().min(0).max(10).optional(),
  /** The first column heads the rows. */
  headerColumn: z.boolean().optional(),
  /** What the table is about, for people who cannot see it. */
  caption: z.string().max(300).optional(),
  captionShown: z.boolean().optional(),
  padding: z.strictObject({ x: z.number().min(0).max(200), y: z.number().min(0).max(200) }),
  lines: z.enum(TABLE_LINES),
  line: z.strictObject({
    width: z.number().min(0).max(20),
    color: ColorValueSchema,
    style: z.enum(BORDER_STYLE_VALUES).optional(),
  }),
  header: CellLookSchema.optional(),
  body: CellLookSchema.optional(),
  /** Fill of every second row. */
  stripe: ColorValueSchema.optional(),
  styles: z
    .record(
      TokenKeySchema,
      z.strictObject({ name: z.string().min(1).max(60), look: CellLookSchema }),
    )
    .refine((s) => Object.keys(s).length <= 50, { message: "A table can have 50 cell styles" })
    .optional(),
});
export type Table = z.infer<typeof TableSchema>;
