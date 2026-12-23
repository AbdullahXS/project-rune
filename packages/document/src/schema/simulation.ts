import { z } from "zod";
import { animated, ColorAnim, NumberAnim, PathAnim, PositionAnim, Vec2Anim } from "./animation.ts";
import { AssetIdSchema, ColorValueSchema } from "./primitives.ts";

/**
 * Particles and fluids (ADR-0020, stage 4).
 *
 * A frame depends only on the settings, the seed and the time, never on which frames were drawn
 * before it. Particles are worked out directly from their birth. A fluid cannot be, so it always
 * runs in the same fixed steps from its beginning.
 *
 * Both begin at `start - prewarm` of their layer. Cutting a layer in two and giving the second part
 * that much more `prewarm` therefore changes nothing.
 */
const LayerIdSchema = z.string().regex(/^l_[A-Za-z0-9]{6,32}$/);
const fraction = animated(z.number().min(0).max(1));
const seed = z.number().int().min(0).max(0xffffffff);
const range = (min: number, max: number) =>
  z
    .tuple([z.number().min(min).max(max), z.number().min(min).max(max)])
    .refine(([a, b]) => a <= b, { message: "The first number must not be above the second" });

/** A value over a life, a density or a heat; `t` runs from 0 to 1. */
const ramp = <S extends z.ZodType>(value: S) =>
  z
    .array(z.strictObject({ t: z.number().min(0).max(1), v: value }))
    .min(1)
    .max(16)
    .refine((s) => s.every((x, i) => i === 0 || x.t > (s[i - 1]?.t ?? -1)), {
      message: "Stops must be in ascending order",
    });

export const ParticlesPropsSchema = z.strictObject({
  seed,
  emitter: z.strictObject({
    /** Where new particles start, around `position`. Lengths are layer pixels. */
    shape: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("point") }),
      z.strictObject({ kind: z.literal("box"), size: Vec2Anim }),
      z.strictObject({ kind: z.literal("ellipse"), size: Vec2Anim, edge: z.boolean().optional() }),
      z.strictObject({ kind: z.literal("path"), path: PathAnim }),
      /**
       * From another layer as it looks when the particles begin: letters that turn to dust. Its place
       * counts, `position` moves on from there. With `sweep`, only points near a line that crosses
       * the layer give off particles: `progress` 0 is before it, 1 is past it.
       */
      z.strictObject({
        kind: z.literal("layer"),
        layerId: LayerIdSchema,
        from: z.enum(["edge", "area"]),
        /** Particles take the colour of the point they come from. */
        color: z.boolean().optional(),
        sweep: z
          .strictObject({
            /** Degrees the line moves in: 0 is right, 90 is down. */
            direction: z.number().min(-36000).max(36000),
            progress: fraction,
            /** Width of the line, as a share of the way. */
            width: z.number().min(0.001).max(1),
          })
          .optional(),
      }),
    ]),
    /** Particles stay where they were born, so a moving emitter leaves a trail. */
    position: PositionAnim,
    /** Share of the emitter's own movement that new particles take with them. */
    inherit: z.number().min(-10).max(10).optional(),
  }),
  /** Particles per second. */
  rate: animated(z.number().min(0).max(50000)),
  /** Many at once; seconds from when the particles begin. */
  bursts: z
    .array(
      z.strictObject({
        t: z.number().min(0).max(36000),
        count: z.number().int().min(1).max(50000),
      }),
    )
    .max(200)
    .optional(),
  /** Seconds already run when the layer starts, so snow does not begin with an empty sky. */
  prewarm: z.number().min(0).max(36000).optional(),
  /** Seconds, from and to: each particle has its own. */
  life: range(0.01, 600),
  /** Pixels per second. */
  speed: range(0, 100000),
  /** Degrees: 0 is right, 90 is down. */
  direction: NumberAnim,
  /** Degrees of the fan particles leave in; 360 is every way. */
  spread: animated(z.number().min(0).max(360)),
  /** Pixels per second squared. Does not animate: that would need the frame before. */
  gravity: z.tuple([z.number().min(-1e5).max(1e5), z.number().min(-1e5).max(1e5)]).optional(),
  /** Speed lost: after 1 / drag seconds about a third is left. */
  drag: z.number().min(0).max(100).optional(),
  /** Carries particles off their way by a flowing field, more and more over their first second. */
  turbulence: z
    .strictObject({
      amount: animated(z.number().min(0).max(10000)),
      scale: z.number().min(1).max(10000),
      speed: z.number().min(0).max(100),
    })
    .optional(),
  look: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("circle"), softness: z.number().min(0).max(1) }),
    z.strictObject({ kind: z.literal("square") }),
    /** Stretched along its movement, `length` seconds of it: rain, sparks. */
    z.strictObject({ kind: z.literal("streak"), length: z.number().min(0).max(10) }),
    /** Pictures and drawings, one of them for each particle. */
    z.strictObject({ kind: z.literal("asset"), assetIds: z.array(AssetIdSchema).min(1).max(16) }),
    /** Drops that flow into each other where they meet. */
    z.strictObject({ kind: z.literal("liquid"), merge: z.number().min(0).max(1) }),
  ]),
  /** Pixels across, from and to. */
  size: range(0, 10000),
  sizeOverLife: ramp(z.number().min(0).max(100)).optional(),
  opacityOverLife: ramp(z.number().min(0).max(1)).optional(),
  /** One stop is one colour. Tokens follow the brand. */
  colorOverLife: ramp(ColorValueSchema),
  /** Each particle keeps one of the colours, picked at random, instead of going through them. */
  oneColor: z.boolean().optional(),
  /** Degrees at birth, and degrees per second. */
  rotation: range(-36000, 36000).optional(),
  spin: range(-36000, 36000).optional(),
  /** Nearer particles are larger and faster: 0 is flat, 1 spreads them from half to double. */
  depth: z.number().min(0).max(1).optional(),
  /** How particles lie over each other; the layer's own blend mode is for the whole. */
  overlap: z.enum(["normal", "add"]),
  /** About how many may be alive at once. Above it, all of the stream gets thinner evenly. */
  max: z.number().int().min(1).max(100000),
});
export type ParticlesProps = z.infer<typeof ParticlesPropsSchema>;

export const FluidSourceIdSchema = z.string().regex(/^u_[A-Za-z0-9]{6,32}$/);
export const FluidSourceSchema = z.strictObject({
  id: FluidSourceIdSchema,
  name: z.string().min(1).max(120),
  off: z.boolean().optional(),
  /** An ellipse, or another layer as it looks at each moment: words that burn. */
  layerId: LayerIdSchema.optional(),
  position: PositionAnim,
  /** Of the ellipse. */
  size: Vec2Anim,
  /** How fast the place fills up towards 1: at 1, about two thirds in the first second. */
  amount: animated(z.number().min(0).max(100)),
  heat: animated(z.number().min(0).max(100)),
  /** Pixels per second it is blown with, also while nothing is given off. */
  push: Vec2Anim,
});
export type FluidSource = z.infer<typeof FluidSourceSchema>;

/** Smoke, fire and ink: a real flow, worked out on the graphics chip. 0,0 is the centre. */
export const FluidPropsSchema = z.strictObject({
  width: z.number().int().min(16).max(16384),
  height: z.number().int().min(16).max(16384),
  /** Cells along the longer side. Part of the picture, so it is a setting and never adapts. */
  detail: z.number().int().min(32).max(1024),
  seed,
  prewarm: z.number().min(0).max(36000).optional(),
  sources: z.array(FluidSourceSchema).max(16),
  /** Pixels per second squared that heat 1 is lifted with. */
  lift: NumberAnim,
  /** Everything is carried along. */
  wind: Vec2Anim,
  /** Keeps small whirls alive that the calculation would wash out. */
  swirl: fraction,
  /** Pixels per second squared it is stirred with. */
  turbulence: animated(z.number().min(0).max(10000)),
  /** Shares lost per second. */
  fade: animated(z.number().min(0).max(100)),
  cool: animated(z.number().min(0).max(100)),
  slow: animated(z.number().min(0).max(100)),
  /** Whether the edges of the layer are walls. */
  walls: z.boolean().optional(),
  look: z.strictObject({
    colors: ramp(ColorValueSchema),
    /** What runs along `colors`. */
    by: z.enum(["density", "heat"]),
    /** How much one unit of density covers. */
    cover: animated(z.number().min(0).max(100)),
    /** Light from one side, with the shadow the smoke throws on itself. */
    /** `direction` is where it comes from: -90 is above. */
    light: z.strictObject({ direction: NumberAnim, amount: fraction, color: ColorAnim }).optional(),
    /** Light given off by heat. */
    glow: animated(z.number().min(0).max(100)),
  }),
});
export type FluidProps = z.infer<typeof FluidPropsSchema>;
