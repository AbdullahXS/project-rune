import { z } from "zod";
import { HandleSchema } from "./animation.ts";
import { ColorValueSchema } from "./primitives.ts";

/** Ways to get from one clip to the next. Angles are the direction of the movement in degrees. */
export const TRANSITIONS = {
  dissolve: { label: "Dissolve", uses: [] },
  dip: { label: "Dip to colour", uses: ["color"] },
  wipe: { label: "Wipe", uses: ["angle", "softness"] },
  slide: { label: "Slide over", uses: ["angle"] },
  push: { label: "Push", uses: ["angle"] },
} as const satisfies Record<
  string,
  { label: string; uses: readonly ("color" | "angle" | "softness")[] }
>;
export type TransitionKind = keyof typeof TRANSITIONS;
export const TRANSITION_KINDS = Object.keys(TRANSITIONS) as TransitionKind[];

/** Where the transition lies against the cut. */
export const TRANSITION_ALIGNS = ["center", "start", "end"] as const;

const shape = {
  kind: z.enum(TRANSITION_KINDS as [TransitionKind, ...TransitionKind[]]),
  /** Seconds. */
  duration: z.number().min(0.001).max(600),
  /** Handles of the curve from 0 to 1, as between two keys. Left out: even. */
  ease: z.strictObject({ out: HandleSchema, in: HandleSchema }).optional(),
  color: ColorValueSchema.optional(),
  /** 0 goes to the right, 90 down. */
  angle: z.number().min(-3600).max(3600).optional(),
  /** Width of a wipe's soft edge as a share of the way. */
  softness: z.number().min(0).max(1).optional(),
};

/** At the end of a clip that nothing follows. */
export const TransitionOutSchema = z.strictObject(shape);
/** At the beginning of a clip; with `from`, out of the clip that ends there. */
export const TransitionInSchema = z.strictObject({
  ...shape,
  from: z
    .string()
    .regex(/^l_[A-Za-z0-9]{6,32}$/)
    .optional(),
  align: z.enum(TRANSITION_ALIGNS).optional(),
});
export type TransitionOut = z.infer<typeof TransitionOutSchema>;
export type TransitionIn = z.infer<typeof TransitionInSchema>;
