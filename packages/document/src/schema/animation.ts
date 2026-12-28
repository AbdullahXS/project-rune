import { z } from "zod";
import { ColorValueSchema } from "./primitives.ts";

/** Seconds from the start of the composition. */
export const TimeSchema = z.number().min(-3600).max(36000);

/** Handle of the easing curve between two keys, normalised to the segment. y may overshoot. */
export const HandleSchema = z.tuple([z.number().min(0).max(1), z.number().min(-10).max(10)]);

export const Vec2Schema = z.tuple([z.number().min(-1e6).max(1e6), z.number().min(-1e6).max(1e6)]);
export type Vec2 = z.infer<typeof Vec2Schema>;

export const keyShape = {
  t: TimeSchema,
  /** First handle of the segment that starts here. Left out: linear. */
  out: HandleSchema.optional(),
  /** Second handle of the segment that ends here. Left out: linear. */
  in: HandleSchema.optional(),
  /** Keep the value until the next key. */
  hold: z.boolean().optional(),
};

const ascending = (keys: readonly { t: number }[]) =>
  keys.every((k, i) => i === 0 || k.t > (keys[i - 1]?.t ?? Number.NEGATIVE_INFINITY));

/** An animatable value with its own shape of keys. `v` applies while there are none. */
export const keyed = <S extends z.ZodType, K extends typeof keyShape>(value: S, key: K) =>
  z.strictObject({
    v: value,
    keys: z
      .array(z.strictObject(key))
      .min(1)
      .max(5000)
      .refine((keys) => ascending(keys as unknown as { t: number }[]), {
        message: "Keyframes must be in ascending time order",
      })
      .optional(),
  });

/** A formula in Rune's own small language, worked out on top of the keys. Read by `@rune/motion`. */
export const ExpressionSchema = z.string().min(1).max(1000);

const isNumeric = (value: z.ZodType) => {
  if (value instanceof z.ZodNumber) return true;
  return value instanceof z.ZodTuple && value.def.items.length === 2;
};

/** Numbers and pairs of numbers may also have a formula. */
export const animated = <S extends z.ZodType>(value: S) => {
  const plain = keyed(value, { ...keyShape, v: value });
  const withFormula = plain.extend({ expr: ExpressionSchema.optional() });
  return isNumeric(value) ? withFormula : (plain as unknown as typeof withFormula);
};

export const NumberAnim = animated(z.number().min(-1e6).max(1e6));
export const Vec2Anim = animated(Vec2Schema);
export const ColorAnim = animated(ColorValueSchema);

/** Position keys may bend the path between them: tangents relative to the key, in pixels. */
export const PositionAnim = z.strictObject({
  v: Vec2Schema,
  keys: z
    .array(
      z.strictObject({
        ...keyShape,
        v: Vec2Schema,
        pathOut: Vec2Schema.optional(),
        pathIn: Vec2Schema.optional(),
      }),
    )
    .min(1)
    .max(5000)
    .refine(ascending, { message: "Keyframes must be in ascending time order" })
    .optional(),
  expr: ExpressionSchema.optional(),
});

/** Points with Bézier tangents relative to each point. */
export const BezierPathSchema = z.strictObject({
  closed: z.boolean(),
  points: z
    .array(z.strictObject({ p: Vec2Schema, i: Vec2Schema.optional(), o: Vec2Schema.optional() }))
    .min(1)
    .max(2000),
});
export type BezierPath = z.infer<typeof BezierPathSchema>;
export const PathAnim = animated(BezierPathSchema);

export interface Keyframe<T> {
  t: number;
  v: T;
  out?: [number, number] | undefined;
  in?: [number, number] | undefined;
  hold?: boolean | undefined;
  pathOut?: Vec2 | undefined;
  pathIn?: Vec2 | undefined;
}
/** Any animatable value. */
export interface Animated<T> {
  v: T;
  keys?: Keyframe<T>[] | undefined;
  expr?: string | undefined;
}
