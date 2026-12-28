/** What a line is drawn with, beyond one even width. */
import { z } from "zod";
import { ColorValueSchema, GradientSchema } from "./primitives.ts";

export const VectorPaintSchema = z.union([ColorValueSchema, z.literal("none")]);

/** Path data restricted to SVG path command characters and numbers. */
export const PathDataSchema = z.string().regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]{1,200000}$/);

/** Half widths on both sides of the line, as shares of half the line's width. */
const Side = z.number().min(0).max(20);

export const WidthPointSchema = z.strictObject({
  /** Place along the outline, by length: 0 is the start, 1 the end. */
  at: z.number().min(0).max(1),
  /** Left and right as seen when following the line. */
  left: Side,
  right: Side,
});
export type WidthPoint = z.infer<typeof WidthPointSchema>;

/** Widths along every part of an outline. Between two points the width changes smoothly. */
export const StrokeProfileSchema = z.array(WidthPointSchema).min(1).max(64);
export type StrokeProfile = z.infer<typeof StrokeProfileSchema>;

/**
 * A drawing that a brush repeats or bends, as filled outlines in a frame that starts at 0,0. It is
 * a copy, so the drawing it was taken from can change or go.
 */
export const MotifSchema = z.strictObject({
  width: z.number().min(0.001).max(1e6),
  height: z.number().min(0.001).max(1e6),
  parts: z
    .array(
      z.strictObject({
        d: z.string().regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]{1,20000}$/),
        fill: VectorPaintSchema,
        fillGradient: GradientSchema.optional(),
        fillRule: z.enum(["nonzero", "evenodd"]).optional(),
        opacity: z.number().min(0).max(1).optional(),
      }),
    )
    .min(1)
    .max(40),
});
export type Motif = z.infer<typeof MotifSchema>;

const share = z.number().min(0).max(1);
const motif = {
  motif: MotifSchema,
  /** Paint everything in the colour of the line instead of the motif's own. */
  tint: z.boolean().optional(),
};
const flips = { flipX: z.boolean().optional(), flipY: z.boolean().optional() };

/** The width of the line is the size of the pen, or the height of the motif. */
export const BrushSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("pen"),
    /** Degrees the flat pen is held at. */
    angle: z.number().min(-360).max(360),
    /** Thickness of the pen as a share of its width: 1 is a round pen. */
    flat: z.number().min(0.01).max(1),
  }),
  z.strictObject({
    kind: z.literal("scatter"),
    ...motif,
    /** From one copy to the next, in sizes of the motif. */
    spacing: z.number().min(0.05).max(20),
    /** Degrees added to every copy. */
    turn: z.number().min(-360).max(360),
    /** Copies turn with the line. */
    follow: z.boolean(),
    /** How much copies differ: in size, distance, direction, and distance from the line. */
    varySize: share,
    varySpacing: share,
    varyTurn: share,
    spread: z.number().min(0).max(20),
    seed: z.number().int().min(0).max(999999),
  }),
  /** One motif bent along the whole line. */
  z.strictObject({ kind: z.literal("art"), ...motif, ...flips }),
  /** The motif over and over, stretched a little so that whole copies fit. */
  z.strictObject({
    kind: z.literal("pattern"),
    ...motif,
    ...flips,
    /** Between two copies, in lengths of the motif. */
    gap: z.number().min(0).max(20),
  }),
]);
export type Brush = z.infer<typeof BrushSchema>;

/** Steps between each two neighbouring children of a group. */
export const BlendSchema = z.strictObject({
  steps: z.number().int().min(1).max(100),
  /** The line the steps follow from the first shape to the second, in the group's coordinates. */
  spine: PathDataSchema.optional(),
});
export type Blend = z.infer<typeof BlendSchema>;
