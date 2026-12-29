import { z } from "zod";
import {
  AssetIdSchema,
  HexColorSchema,
  SpotNameSchema,
  TokenKeySchema,
  tokenRef,
} from "./primitives.ts";

export const COLOR_ROLES = [
  "bg",
  "surface",
  "text",
  "muted",
  "accent",
  "on-accent",
  "border",
  "success",
  "warning",
  "danger",
  "other",
] as const;

const Ink = z.number().min(0).max(100);
/** An ink of its own, and what stands in for it where only four inks are printed, in percent. */
export const SpotInkSchema = z.strictObject({
  name: SpotNameSchema,
  cmyk: z.tuple([Ink, Ink, Ink, Ink]),
});
export type SpotInk = z.infer<typeof SpotInkSchema>;

export const ColorTokenSchema = z.strictObject({
  /** What a screen shows, also for a spot colour. */
  value: HexColorSchema,
  role: z.enum(COLOR_ROLES).optional(),
  spot: SpotInkSchema.optional(),
});

export const FontTokenSchema = z.strictObject({
  family: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/),
  source: z.enum(["google", "system", "asset"]),
  weights: z.array(z.number().int().min(100).max(900).multipleOf(100)).min(1).max(9),
  fallback: z.enum(["sans-serif", "serif", "monospace", "system-ui"]),
  assetId: AssetIdSchema.optional(),
});

/** A composite text style. `font` is a key of `dna.font`. */
export const TextTokenSchema = z.strictObject({
  font: TokenKeySchema,
  size: z.number().min(6).max(400),
  lineHeight: z.number().min(0.5).max(4),
  weight: z.number().int().min(100).max(900).multipleOf(100),
  letterSpacing: z.number().min(-0.2).max(1).optional(),
  transform: z.enum(["none", "uppercase", "lowercase", "capitalize"]).optional(),
});

export const ShadowLayerSchema = z.strictObject({
  x: z.number().min(-200).max(200),
  y: z.number().min(-200).max(200),
  blur: z.number().min(0).max(400),
  spread: z.number().min(-200).max(200),
  color: HexColorSchema,
  inset: z.boolean().optional(),
});
export const ShadowTokenSchema = z.array(ShadowLayerSchema).min(1).max(6);

const unit = z.number().min(0).max(1);
const coord = z.number().min(-2).max(3);
export const EasingTokenSchema = z.tuple([unit, coord, unit, coord]);

export const SpaceTokenSchema = z.number().min(0).max(1000);
export const RadiusTokenSchema = z.number().min(0).max(10000);
export const DurationTokenSchema = z.number().int().min(0).max(10000);

/** Per-group value schemas, used by `token.upsert`. */
export const TOKEN_VALUE_SCHEMAS = {
  color: ColorTokenSchema,
  space: SpaceTokenSchema,
  radius: RadiusTokenSchema,
  shadow: ShadowTokenSchema,
  font: FontTokenSchema,
  text: TextTokenSchema,
  duration: DurationTokenSchema,
  easing: EasingTokenSchema,
} as const;

/**
 * Visual DNA: the project's brand system. Shared by web layouts, vectors, motion and export.
 * Token groups are keyed by the same names used in token paths (`color.accent` → `dna.color.accent`).
 */
export const VisualDNASchema = z.strictObject({
  color: z.record(TokenKeySchema, ColorTokenSchema),
  space: z.record(TokenKeySchema, SpaceTokenSchema),
  radius: z.record(TokenKeySchema, RadiusTokenSchema),
  shadow: z.record(TokenKeySchema, ShadowTokenSchema),
  font: z.record(TokenKeySchema, FontTokenSchema),
  text: z.record(TokenKeySchema, TextTokenSchema),
  duration: z.record(TokenKeySchema, DurationTokenSchema),
  easing: z.record(TokenKeySchema, EasingTokenSchema),
  motion: z.strictObject({ intensity: z.enum(["none", "subtle", "expressive"]) }),
  illustration: z.strictObject({
    style: z.string().max(500),
    strokeWidth: z.number().min(0).max(32),
    cornerStyle: z.enum(["sharp", "rounded"]),
    palette: z.array(tokenRef("color")).max(12),
  }),
  icons: z.strictObject({
    style: z.enum(["outline", "solid", "duotone"]),
    strokeWidth: z.number().min(0).max(8),
  }),
  layout: z.strictObject({
    maxWidth: z.number().int().min(320).max(4000),
    gutter: z.number().int().min(0).max(200),
    sectionPadding: z.strictObject({
      desktop: z.number().int().min(0).max(400),
      tablet: z.number().int().min(0).max(400),
      mobile: z.number().int().min(0).max(400),
    }),
  }),
  source: z
    .strictObject({ brandKitId: z.string().min(1).max(64), syncedAt: z.iso.datetime() })
    .optional(),
});

export type VisualDNA = z.infer<typeof VisualDNASchema>;
