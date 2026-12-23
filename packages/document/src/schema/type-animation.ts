import { z } from "zod";
import { animated, ColorAnim, NumberAnim, Vec2Anim } from "./animation.ts";

/** Text animators: a selector says which letters, words or lines, the rest says what they do. */

const fraction = animated(z.number().min(0).max(1));

export const SELECTOR_SHAPES = [
  "square",
  "ramp-up",
  "ramp-down",
  "triangle",
  "round",
  "smooth",
] as const;

export const TextSelectorSchema = z.strictObject({
  unit: z.enum(["letter", "word", "line"]),
  /** The selected range, as fractions of all units. */
  start: fraction,
  end: fraction,
  /** Slides the range. Animate it and the units follow one after another. */
  offset: animated(z.number().min(-2).max(2)),
  /** How strongly the selected units are changed; negative turns the change around. */
  amount: animated(z.number().min(-1).max(1)),
  shape: z.enum(SELECTOR_SHAPES),
  /** Takes the units in a random order that this number decides. */
  shuffle: z.number().int().min(0).max(100000).optional(),
  /** Every unit wavers by itself, `speed` times a second. */
  wiggle: z
    .strictObject({
      speed: z.number().min(0).max(60),
      seed: z.number().int().min(0).max(100000),
    })
    .optional(),
});

export const TextAnimatorIdSchema = z.string().regex(/^x_[A-Za-z0-9]{6,32}$/);

/** The state selected units are in. Left out: unchanged. */
export const TextAnimatorSchema = z.strictObject({
  id: TextAnimatorIdSchema,
  name: z.string().min(1).max(120),
  off: z.boolean().optional(),
  selector: TextSelectorSchema,
  /** Layer pixels. */
  position: Vec2Anim.optional(),
  scale: Vec2Anim.optional(),
  rotation: NumberAnim.optional(),
  opacity: fraction.optional(),
  blur: animated(z.number().min(0).max(500)).optional(),
  /** Extra space after each selected unit, in em. */
  tracking: animated(z.number().min(-1).max(20)).optional(),
  fill: ColorAnim.optional(),
});
export type TextAnimator = z.infer<typeof TextAnimatorSchema>;
