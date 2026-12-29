import { z } from "zod";
import { WebAddressSchema } from "./origin.ts";
import { TokenKeySchema } from "./primitives.ts";

/** Numbers and look of a chart. The asset's shapes are drawn from them and can be drawn again. */
export const CHART_TYPES = [
  "bar",
  "stacked-bar",
  "line",
  "area",
  "pie",
  "donut",
  "scatter",
] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const CHART_LIMITS = { rows: 200, series: 12, colors: 12 } as const;

const Colour = z.string().regex(/^(#[0-9a-fA-F]{6}|color\.[a-zA-Z][a-zA-Z0-9_-]{0,47})$/);
const Words = z.string().max(120);
const Amount = z.number().min(-1e15).max(1e15);

/** The first column holds the names of the rows (for a scatter chart: the values across). */
export const ChartTableSchema = z
  .strictObject({
    columns: z
      .array(z.string().max(80))
      .min(2)
      .max(CHART_LIMITS.series + 1),
    rows: z
      .array(
        z.strictObject({
          label: z.string().max(80),
          values: z.array(Amount.nullable()).max(CHART_LIMITS.series),
        }),
      )
      .max(CHART_LIMITS.rows),
  })
  .refine((t) => t.rows.every((r) => r.values.length === t.columns.length - 1), {
    message: "Every row needs one value for each series",
  });
export type ChartTable = z.infer<typeof ChartTableSchema>;

/** Where the numbers came from. They are fetched again only when somebody asks. */
export const ChartSourceSchema = z.strictObject({
  name: z.string().min(1).max(200),
  url: WebAddressSchema.optional(),
  /** The day of the numbers, as YYYY-MM-DD. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type ChartSource = z.infer<typeof ChartSourceSchema>;

export const ChartSchema = z.strictObject({
  type: z.enum(CHART_TYPES),
  table: ChartTableSchema,
  width: z.number().min(120).max(4000),
  height: z.number().min(120).max(4000),
  title: Words.optional(),
  xTitle: Words.optional(),
  yTitle: Words.optional(),
  /** One for each series, or for each slice. */
  colors: z.array(Colour).min(1).max(CHART_LIMITS.colors),
  text: Colour,
  /** Lines of the grid and the axis. */
  line: Colour,
  /** What the chart stands on: gaps, rings and hatching take it. */
  ground: Colour,
  /** Paints the ground as part of the artwork. */
  filled: z.boolean().optional(),
  /** A key of `dna.font`. */
  font: TokenKeySchema.optional(),
  textSize: z.number().min(6).max(60),
  horizontal: z.boolean().optional(),
  /** Every row adds up to 100 %. */
  share: z.boolean().optional(),
  /** Areas on top of each other instead of behind each other. */
  stack: z.boolean().optional(),
  smooth: z.boolean().optional(),
  /** Numbers written at the marks. */
  values: z.boolean().optional(),
  /** `beside`: names stand at the lines or slices themselves. */
  legend: z.enum(["none", "top", "right", "bottom", "beside"]),
  /** Hatching, marker shapes and dashes, so that series differ without colour. */
  patterns: z.boolean().optional(),
  grid: z.boolean().optional(),
  min: Amount.optional(),
  max: Amount.optional(),
  decimals: z.number().int().min(0).max(6).optional(),
  separator: z.enum(["comma", "point", "space", "none"]).optional(),
  prefix: z.string().max(8).optional(),
  suffix: z.string().max(8).optional(),
  /** Share of its place that a bar fills. */
  bar: z.number().min(0.1).max(1).optional(),
  radius: z.number().min(0).max(100).optional(),
  hole: z.number().min(0.1).max(0.9).optional(),
  lineWidth: z.number().min(0.5).max(20).optional(),
  marker: z.number().min(0).max(40).optional(),
  source: ChartSourceSchema.optional(),
});
export type Chart = z.infer<typeof ChartSchema>;
