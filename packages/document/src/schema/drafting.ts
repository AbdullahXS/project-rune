import { z } from "zod";
import { HexColorSchema } from "./primitives.ts";

/**
 * A technical drawing. Every length is in millimetres as a 64-bit float, whatever unit is shown, and
 * y grows upwards. One inch is exactly 25.4, so feet and inches lose nothing; at the largest
 * coordinate allowed (1000 km) neighbouring numbers are still about 0.0001 mm apart.
 */
export const DRAFT_REACH = 1e9;
const Mm = z.number().min(-DRAFT_REACH).max(DRAFT_REACH);
const Size = z.number().min(0).max(DRAFT_REACH);
const PtSchema = z.tuple([Mm, Mm]);
const Degrees = z.number().min(-3600).max(3600);
/** Millimetres on paper, for what keeps its size at every drawing scale. */
const Paper = z.number().min(0.01).max(1000);

export const DraftIdSchema = z.string().regex(/^e_[A-Za-z0-9]{6,32}$/);
export const DraftLayerIdSchema = z.string().regex(/^l_[A-Za-z0-9]{1,32}$/);

/** A straight or round part of the drawing: a whole entity, or side `s` of a polyline. */
export const DraftSideSchema = z.strictObject({
  e: DraftIdSchema,
  s: z.number().int().min(0).max(100_000).optional(),
});
export type DraftSide = z.infer<typeof DraftSideSchema>;

/** A point that follows the geometry it was picked on. */
export const DraftAnchorSchema = z.union([
  z.strictObject({ p: PtSchema }),
  z.strictObject({ e: DraftIdSchema, at: z.enum(["a", "b", "mid", "centre"]) }),
  /** Corner of a polyline. */
  z.strictObject({ e: DraftIdSchema, v: z.number().int().min(0).max(100_000) }),
  /** Middle of a side of a polyline. */
  z.strictObject({ e: DraftIdSchema, m: z.number().int().min(0).max(100_000) }),
  /** Quarter point of a circle: 0 right, 1 top, 2 left, 3 bottom. */
  z.strictObject({ e: DraftIdSchema, q: z.number().int().min(0).max(3) }),
  /** Where two sides meet, or would meet if they went on; `near` picks one of two crossings. */
  z.strictObject({
    x: z.tuple([DraftSideSchema, DraftSideSchema]),
    near: PtSchema.optional(),
  }),
]);
export type DraftAnchor = z.infer<typeof DraftAnchorSchema>;

const base = { id: DraftIdSchema, layer: DraftLayerIdSchema };
export const DRAFT_HATCHES = [
  "solid",
  "lines",
  "double",
  "cross",
  "brick",
  "concrete",
  "insulation",
  "earth",
  "dots",
] as const;

export const DraftEntitySchema = z.discriminatedUnion("type", [
  z.strictObject({ ...base, type: z.literal("line"), a: PtSchema, b: PtSchema }),
  z.strictObject({ ...base, type: z.literal("circle"), c: PtSchema, r: Size }),
  /** Anticlockwise from `from` to `to`, in degrees from the right. */
  z.strictObject({
    ...base,
    type: z.literal("arc"),
    c: PtSchema,
    r: Size,
    from: Degrees,
    to: Degrees,
  }),
  z.strictObject({
    ...base,
    type: z.literal("polyline"),
    /** x, y and, for a round side to the next point, the tangent of a quarter of its angle. */
    points: z
      .array(z.union([PtSchema, z.tuple([Mm, Mm, z.number().min(-1e6).max(1e6)])]))
      .min(2)
      .max(20_000),
    closed: z.boolean(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("text"),
    at: PtSchema,
    text: z.string().min(1).max(2000),
    height: Paper,
    angle: Degrees,
    align: z.enum(["left", "centre", "right"]),
  }),
  z.strictObject({
    ...base,
    type: z.literal("dimension"),
    /** `linear` measures along `angle`, `aligned` straight from point to point. */
    kind: z.enum(["linear", "aligned"]),
    from: DraftAnchorSchema,
    to: DraftAnchorSchema,
    angle: Degrees.optional(),
    /** From the first point to the dimension line, to the left of the measured direction. */
    off: Mm,
    /** Where the words stand between the two ends; past 0 or 1 is outside. */
    along: z.number().min(-1000).max(1000).optional(),
    /** Replaces the measured value; `<>` in it stands for the value. */
    text: z.string().max(80).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("angle"),
    corner: DraftAnchorSchema,
    from: DraftAnchorSchema,
    to: DraftAnchorSchema,
    /** Radius of the dimension arc, measured anticlockwise from `from` to `to`. */
    off: Size,
    text: z.string().max(80).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("radius"),
    of: DraftSideSchema,
    across: z.boolean(),
    /** Direction and distance of the words from the centre. */
    turn: Degrees,
    off: Size,
    text: z.string().max(80).optional(),
  }),
  /** Area, or length around, written beside a shape or in the field of lines around `seed`. */
  z.strictObject({
    ...base,
    type: z.literal("reading"),
    of: z.array(DraftIdSchema).min(1).max(500),
    seed: PtSchema.optional(),
    kind: z.enum(["area", "length"]),
    /** From the middle of what is measured. */
    by: PtSchema,
    text: z.string().max(80).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("leader"),
    to: DraftAnchorSchema,
    /** From the tip to where the words begin. */
    by: PtSchema,
    text: z.string().max(500),
  }),
  z.strictObject({
    ...base,
    type: z.literal("hatch"),
    /** Outlines around the area. With a `seed`, the closed field of these lines around it. */
    of: z.array(DraftIdSchema).min(1).max(500),
    seed: PtSchema.optional(),
    pattern: z.enum(DRAFT_HATCHES),
    /** Millimetres on paper between the lines. */
    spacing: z.number().min(0.2).max(100),
    angle: Degrees,
  }),
]);
export type DraftEntity = z.infer<typeof DraftEntitySchema>;

export const DRAFT_LINES = ["solid", "dashed", "centre", "dotted", "phantom"] as const;
export const DraftLayerSchema = z.strictObject({
  id: DraftLayerIdSchema,
  name: z.string().min(1).max(120),
  color: HexColorSchema,
  /** Line width in millimetres on paper. */
  width: z.number().min(0.05).max(5),
  line: z.enum(DRAFT_LINES),
  hidden: z.boolean().optional(),
  locked: z.boolean().optional(),
});
export type DraftLayer = z.infer<typeof DraftLayerSchema>;

/** A rule the geometry keeps while it is changed. */
export const DraftRuleSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.enum(["parallel", "perpendicular", "equal", "tangent"]),
    a: DraftSideSchema,
    b: DraftSideSchema,
  }),
  z.strictObject({ kind: z.enum(["level", "upright"]), a: DraftSideSchema }),
  z.strictObject({ kind: z.literal("length"), a: DraftSideSchema, value: Size }),
  z.strictObject({ kind: z.literal("joined"), a: DraftAnchorSchema, b: DraftAnchorSchema }),
  z.strictObject({ kind: z.literal("fixed"), a: DraftAnchorSchema, p: PtSchema }),
]);
export type DraftRule = z.infer<typeof DraftRuleSchema>;

export const DRAFT_UNITS = ["mm", "cm", "m", "in", "ft"] as const;
export type DraftUnit = (typeof DRAFT_UNITS)[number];

export const DraftSheetSchema = z.strictObject({
  /** The unit values are shown and typed in. `ft` shows feet and inches. */
  unit: z.enum(DRAFT_UNITS),
  /** Decimal places; for inches and feet the finest fraction, as a power of two (4 is 1/16). */
  precision: z.number().int().min(0).max(6),
  /** Real millimetres shown by one millimetre of paper: 50 is a scale of 1:50, 0.5 is 2:1. */
  scale: z.number().min(1e-4).max(1e6),
  /** The point of the drawing at 0, 0 of the artwork, so that far-off sites keep their precision. */
  origin: PtSchema,
  /** Letters of dimensions, millimetres on paper. */
  textHeight: Paper,
  /** Ends of dimension lines; plans of buildings mostly use ticks. Arrows when absent. */
  ends: z.enum(["arrow", "tick", "dot"]).optional(),
  layers: z.array(DraftLayerSchema).min(1).max(1000),
  rules: z.array(DraftRuleSchema).max(5000).optional(),
});
export type DraftSheet = z.infer<typeof DraftSheetSchema>;

export const MAX_DRAFT_ENTITIES = 20_000;
export const DraftingSchema = DraftSheetSchema.extend({
  entities: z
    .record(DraftIdSchema, DraftEntitySchema)
    .refine((all) => Object.keys(all).length <= MAX_DRAFT_ENTITIES, "Too many shapes"),
});
export type Drafting = z.infer<typeof DraftingSchema>;
